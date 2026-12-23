#!/usr/bin/env node
/**
 * Per-route JavaScript budgets for the four Next apps (docs/performance-round-2.md §7.1). Reads a
 * finished production build and fails when a route ships more first-load JavaScript than its limit.
 *
 *   node scripts/perf/budgets.mjs [--check] [--apps admin,platform,web,marketing]   # CI: after `pnpm run build`
 *   node scripts/perf/budgets.mjs --update [--apps …]                    # limits := current size × 1.03
 *
 * What it measures is exactly what `build.mjs` measures, from `.next/diagnostics/route-bundle-stats.json`:
 * per route, gzip level 9 over the union of its first-load chunks; the chunks every route shares; and
 * the raw size of every CSS file under `.next/static` (the limit; their gzip size is printed beside it,
 * since that is what travels). `/_not-found` and `/_global-error` are left out. Sizes are KB (1024 bytes).
 *
 * The limits live in `scripts/perf/budgets/<app>.json`, one file per app so each owner ratchets its own:
 *
 *   { "shared": 204, "default": 450, "routes": { "/[locale]/products/[id]": 800 }, "css": 160,
 *     "forbiddenInFirstLoad": [{ "name": "tiptap", "marker": "ProseMirror" }] }
 *
 * An app with a `cssRoutes` map (marketing) is held to what each page loads instead of the sum of every
 * sheet: a route listed there has its own limit, every other page uses `css`. A page nobody else shares
 * a sheet with (the sign-up) then never counts against the landing page.
 *
 * The check fails when a route is over its limit (a route not listed uses `default`), when the shared
 * chunks or the CSS are over theirs, or when a forbidden marker shows up in any route's first-load
 * chunks. A marker that appears in none of the app's chunks fails too, so a library that renames its
 * marker string cannot make the check pass blind. 0.5% over a limit is tolerated: zlib output can
 * differ slightly between Node and zlib versions (CI and dev both run Node 26.3 today).
 *
 * `--update` rewrites every limit to the current size × 1.03 and keeps `default` and the markers. Use
 * it only in a commit whose body says why a limit grew; the owner accepts every increase. Node
 * built-ins only. Writes a Markdown table of failures to `$GITHUB_STEP_SUMMARY` when CI sets it.
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BUDGET_DIR = path.join(import.meta.dirname, "budgets");
const TOLERANCE = 1.005;
const HEADROOM = 1.03;
const IGNORED_ROUTES = /^\/_(not-found|global-error)/;

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const option = (name) => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (i === -1) return undefined;
    return argv[i].includes("=") ? argv[i].split("=")[1] : argv[i + 1];
};
const apps = String(option("apps") ?? "admin,platform,web,marketing").split(",");
const update = flag("update");

const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10;
const ceilKb = (value) => Math.ceil(value * 10) / 10;

/** Every file under `dir` with the extension, recursively. */
function walk(dir, ext) {
    if (!existsSync(dir)) return [];
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(p, ext));
        else if (entry.name.endsWith(ext)) out.push(p);
    }
    return out;
}

/** The raw CSS bytes each page loads (its layouts' sheets and its own), by route without the route groups. */
function cssByRoute(dir) {
    const app = path.join(dir, ".next/server/app");
    const suffix = "page_client-reference-manifest.js";
    const routes = {};
    for (const file of walk(app, suffix)) {
        const route = `/${path.relative(app, path.dirname(file))}`.replace(/\/\([^/]+\)/g, "") || "/";
        if (IGNORED_ROUTES.test(route)) continue;
        const sheets = new Set(readFileSync(file, "utf8").match(/static\/[^"\\]+\.css/g) ?? []);
        routes[route] = kb([...sheets].reduce((sum, sheet) => sum + statSync(path.join(dir, ".next", sheet)).size, 0));
    }
    return routes;
}

/** The measured state of one app's build. */
function measure(app) {
    const dir = path.join(ROOT, "apps", app);
    const statsFile = path.join(dir, ".next/diagnostics/route-bundle-stats.json");
    if (!existsSync(statsFile)) throw new Error(`${path.relative(ROOT, statsFile)} is missing: build ${app} first`);
    const routes = JSON.parse(readFileSync(statsFile, "utf8")).filter(
        (r) => !IGNORED_ROUTES.test(r.route) && r.firstLoadChunkPaths?.length,
    );
    const gzip = new Map();
    const text = new Map();
    const read = (rel) => {
        if (!text.has(rel)) {
            const buf = readFileSync(path.join(dir, rel));
            text.set(rel, buf);
            gzip.set(rel, gzipSync(buf, { level: 9 }).length);
        }
        return text.get(rel);
    };
    const size = (files) =>
        files.reduce((sum, f) => {
            read(f);
            return sum + gzip.get(f);
        }, 0);
    const shared = routes.reduce(
        (acc, r) => (acc === null ? new Set(r.firstLoadChunkPaths) : new Set(r.firstLoadChunkPaths.filter((c) => acc.has(c)))),
        null,
    );
    const cssFiles = walk(path.join(dir, ".next/static"), ".css");
    const css = cssFiles.reduce((sum, f) => sum + statSync(f).size, 0);
    const cssGzip = cssFiles.reduce((sum, f) => sum + gzipSync(readFileSync(f), { level: 9 }).length, 0);
    const allChunks = walk(path.join(dir, ".next/static/chunks"), ".js");
    return {
        app,
        routes: Object.fromEntries(routes.map((r) => [r.route, kb(size(r.firstLoadChunkPaths))])),
        shared: kb(size([...(shared ?? [])])),
        css: kb(css),
        cssGzip: kb(cssGzip),
        cssRoutes: cssByRoute(dir),
        /** Whether `marker` appears in a route's first-load chunks, and anywhere in the app's chunks. */
        firstLoadWith(marker) {
            return routes.filter((r) => r.firstLoadChunkPaths.some((f) => read(f).includes(marker))).map((r) => r.route);
        },
        anywhere(marker) {
            return allChunks.some((f) => readFileSync(f).includes(marker));
        },
    };
}

/** Compares one app's measurements with its budget file; returns failure rows. */
function check(measured, budget) {
    const failures = [];
    const over = (what, now, limit) => {
        if (limit !== undefined && now > limit * TOLERANCE) failures.push({ app: measured.app, what, now, limit });
    };
    for (const [route, now] of Object.entries(measured.routes)) over(route, now, budget.routes?.[route] ?? budget.default);
    over("shared chunks", measured.shared, budget.shared);
    if (budget.cssRoutes) {
        const pages = Object.entries(measured.cssRoutes);
        if (pages.length === 0) over("CSS (raw), no page manifest found", measured.css, 0);
        for (const [route, now] of pages) over(`CSS (raw) of ${route}`, now, budget.cssRoutes[route] ?? budget.css);
    } else over("CSS (raw)", measured.css, budget.css);
    for (const { name, marker } of budget.forbiddenInFirstLoad ?? []) {
        if (!measured.anywhere(marker)) {
            failures.push({
                app: measured.app,
                what: `marker of ${name}`,
                now: "not found",
                limit: `"${marker}" appears in no chunk: update the marker`,
            });
            continue;
        }
        for (const route of measured.firstLoadWith(marker))
            failures.push({ app: measured.app, what: route, now: `ships ${name}`, limit: `${name} must load lazily` });
    }
    return failures;
}

function budgetFile(app) {
    return path.join(BUDGET_DIR, `${app}.json`);
}

function readBudget(app) {
    const file = budgetFile(app);
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { default: null, routes: {}, forbiddenInFirstLoad: [] };
}

const failures = [];
for (const app of apps) {
    const measured = measure(app);
    const budget = readBudget(app);
    if (update) {
        const next = {
            shared: ceilKb(measured.shared * HEADROOM),
            default: budget.default ?? ceilKb(Math.max(...Object.values(measured.routes)) * HEADROOM),
            routes: Object.fromEntries(
                Object.entries(measured.routes)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([route, now]) => [route, ceilKb(now * HEADROOM)]),
            ),
            css: budget.cssRoutes ? budget.css : ceilKb(measured.css * HEADROOM),
            ...(budget.cssRoutes ? { cssRoutes: budget.cssRoutes } : {}),
            forbiddenInFirstLoad: budget.forbiddenInFirstLoad ?? [],
        };
        writeFileSync(budgetFile(app), `${JSON.stringify(next, null, 4)}\n`);
        console.log(`${app}: wrote ${path.relative(ROOT, budgetFile(app))} (${Object.keys(next.routes).length} routes)`);
        continue;
    }
    const rows = check(measured, budget);
    failures.push(...rows);
    console.log(
        `${app}: ${Object.keys(measured.routes).length} routes, shared ${measured.shared} KB, CSS ${measured.css} KB raw (${measured.cssGzip} KB gzip): ${rows.length ? `${rows.length} over budget` : "within budget"}`,
    );
}

if (!update && failures.length) {
    const table = [
        "| app | route or item | now (KB gzip) | limit |",
        "|---|---|---|---|",
        ...failures.map((f) => `| ${f.app} | \`${f.what}\` | ${f.now} | ${f.limit} |`),
    ].join("\n");
    console.error(`\nBundle budgets exceeded (docs/performance-round-2.md §7.1):\n${table}\n`);
    if (process.env.GITHUB_STEP_SUMMARY)
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Bundle budgets exceeded\n\n${table}\n`);
    process.exitCode = 1;
}
