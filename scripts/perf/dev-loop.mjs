#!/usr/bin/env node
/**
 * The `next dev` loop of one app, measured the way a developer lives it:
 *
 *   node scripts/perf/dev-loop.mjs --app admin|web|platform --out <dir> [--keep-cache] [--no-restart]
 *
 * 1. Cold start: `.next/dev` removed (Turbopack's disk cache included), `next dev` spawned, time until
 *    Next prints "Ready".
 * 2. Six representative routes (`routes.mjs`), each loaded twice in a real browser: the first load
 *    compiles the route (cold), the second is the warm request. Wall time to `load`, TTFB, and the
 *    dev server's own log line (`GET … 200 in …(compile: …, render: …)`).
 * 3. HMR: with a page open, one line of a shared component gets a `data-perf-hmr` attribute; the
 *    time until the DOM shows it, then the same for the revert. The file is restored on exit.
 * 4. A 30-page crawl, then the process group's RSS (launcher + next-server + PostCSS workers), the
 *    peak RSS of the whole run, and the number of dev chunks Turbopack wrote.
 * 5. Restart with the disk cache kept (what the spin memory guard does): ready time and the first
 *    load of the six routes again.
 *
 * `--reparse` recomputes the dev-log fields of an existing result from its log, without running.
 *
 * Needs the perf API up (`stack.mjs api-up`) for the panels' sign-in and data. Writes
 * `<out>/dev-<app>.json` and `<out>/dev-<app>.log` (the server output).
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
    APP_DIR,
    HOSTS,
    PORTS,
    acquirePerfLock,
    baseUrl,
    dirStats,
    machine,
    nextBin,
    nextEnv,
    outDir,
    parseArgs,
    playwright,
    readState,
    signIn,
    sleep,
    startServer,
    stats,
    writeJson,
} from "./lib.mjs";
import { routesFor } from "./routes.mjs";

const args = parseArgs();
const app = args.app;
if (!["admin", "web", "platform"].includes(app)) {
    console.error("--app admin|web|platform is required");
    process.exit(2);
}
const out = outDir(args);
const state = readState(args);
const routes = routesFor(app, state.fixtures);
const dir = APP_DIR(app);
const logFile = path.join(out, `dev-${app}.log`);
if (!args.reparse) rmSync(logFile, { force: true });
const report = { app, host: HOSTS[app], machine: machine(), cold: {}, restart: null };

/** HMR edit bookkeeping so an interrupted run never leaves the source modified. */
const hmrFile = path.join(dir, routes.hmr.file);
const hmrOriginal = readFileSync(hmrFile, "utf8");
const restore = () => {
    if (readFileSync(hmrFile, "utf8") !== hmrOriginal) writeFileSync(hmrFile, hmrOriginal);
};
process.on("SIGINT", () => {
    restore();
    process.exit(130);
});

/**
 * Parses Next 16.4's dev request line: ` GET /products 200 in 2.3s (next.js: 2.1s, proxy.ts: 4ms,
 * generate-params: 269ms, application-code: 140ms)`. `next.js` is the framework's share (on a first
 * request: the on-demand compile), `application-code` the app's own render / handler time.
 */
function parseRequestLine(line) {
    const toMs = (v) => (v ? (v.endsWith("ms") ? Number.parseFloat(v) : Number.parseFloat(v) * 1000) : null);
    const m = /\b(GET|POST|HEAD) (\S+) (\d{3}) in ([\d.]+m?s)(?: \((.*)\))?/.exec(line);
    if (!m) return null;
    const parts = Object.fromEntries(
        (m[5] ?? "")
            .split(",")
            .map((p) => p.trim().split(": "))
            .filter((p) => p.length === 2)
            .map(([k, v]) => [k, toMs(v)]),
    );
    return {
        path: m[2],
        status: Number(m[3]),
        ms: toMs(m[4]),
        nextMs: parts["next.js"] ?? parts.compile ?? null,
        appMs: parts["application-code"] ?? parts.render ?? null,
        proxyMs: parts["proxy.ts"] ?? null,
        generateParamsMs: parts["generate-params"] ?? null,
    };
}

async function start(label) {
    const server = startServer({
        name: `next dev ${app}`,
        cmd: nextBin(app),
        args: ["dev", "-p", String(PORTS[app])],
        cwd: dir,
        env: nextEnv(),
        readyPattern: /Ready in/,
        logFile,
        timeoutMs: 600_000,
    });
    const ready = await server.ready;
    console.log(`[${label}] ready in ${ready.ms} ms (${ready.line})`);
    return { server, ready };
}

let peakRss = 0;
function sampleRss(server) {
    const timer = setInterval(() => {
        peakRss = Math.max(peakRss, server.rss().totalMb);
    }, 1000);
    return () => clearInterval(timer);
}

/** One browser load: wall time to `load`, TTFB, and the matching dev-server log line. */
async function load(context, server, route) {
    const page = await context.newPage();
    const since = performance.now();
    const t0 = performance.now();
    let status = null;
    try {
        const res = await page.goto(`${baseUrl(app)}${route}`, { waitUntil: "load", timeout: 600_000 });
        status = res?.status() ?? null;
    } catch (error) {
        status = `error: ${error.message.split("\n")[0]}`;
    }
    const wallMs = Math.round(performance.now() - t0);
    const ttfb = await page
        .evaluate(() => {
            const n = performance.getEntriesByType("navigation")[0];
            return n ? Math.round(n.responseStart - n.requestStart) : null;
        })
        .catch(() => null);
    await page.close();
    const decoded = decodeURI(route.split("?")[0]);
    const entry = server.lines.find(
        (e) =>
            e.t >= since &&
            (() => {
                const p = parseRequestLine(e.line);
                return p && decodeURI(p.path.split("?")[0]) === decoded;
            })(),
    );
    const parsed = entry ? parseRequestLine(entry.line) : null;
    return { route, status, wallMs, ttfbMs: ttfb, server: parsed };
}

async function routeRound(context, server, label) {
    const rows = [];
    for (const route of routes.dev) {
        const cold = await load(context, server, route);
        const warm = await load(context, server, route);
        rows.push({ route, cold, warm });
        console.log(
            `[${label}] ${route}: cold ${cold.wallMs} ms (ttfb ${cold.ttfbMs}, next.js ${cold.server?.nextMs ?? "?"}) warm ${warm.wallMs} ms (ttfb ${warm.ttfbMs})`,
        );
    }
    return rows;
}

async function hmr(context) {
    const page = await context.newPage();
    await page.goto(`${baseUrl(app)}${routes.hmr.route}`, { waitUntil: "load", timeout: 600_000 });
    await sleep(1500);
    const nonce = `p${Date.now().toString(36)}`;
    const { anchor } = routes.hmr;
    if (!hmrOriginal.includes(anchor)) throw new Error(`${routes.hmr.file} has no "${anchor}"`);
    const edited = hmrOriginal.replace(anchor, `${anchor} data-perf-hmr="${nonce}"`);
    /** A full page reload (instead of a hot update) drops this marker. */
    await page.evaluate(() => {
        window.__perfHmrMark = true;
    });
    const t0 = performance.now();
    writeFileSync(hmrFile, edited);
    const applied = await page
        .waitForSelector(`[data-perf-hmr="${nonce}"]`, { state: "attached", timeout: 300_000 })
        .then(() => Math.round(performance.now() - t0))
        .catch(() => null);
    const fullReload = await page.evaluate(() => window.__perfHmrMark !== true).catch(() => null);
    await sleep(1000);
    const t1 = performance.now();
    restore();
    const reverted = await page
        .waitForSelector(`[data-perf-hmr="${nonce}"]`, { state: "detached", timeout: 300_000 })
        .then(() => Math.round(performance.now() - t1))
        .catch(() => null);
    await page.close();
    return { file: routes.hmr.file, route: routes.hmr.route, editToDomMs: applied, revertToDomMs: reverted, fullReload };
}

async function crawl(context, server) {
    const rows = [];
    for (const route of routes.crawl) rows.push(await load(context, server, route));
    const slow = rows.filter((r) => r.wallMs > 2000).length;
    return { visits: rows.length, over2s: slow, totalMs: rows.reduce((s, r) => s + r.wallMs, 0), rows };
}

/** Every request line the dev server logged, split into pages and BFF / API route handlers. */
function requestSummary() {
    const rows = readFileSync(logFile, "utf8").split("\n").map(parseRequestLine).filter(Boolean);
    const pick = (list) => ({
        n: list.length,
        totalMs: stats(list.map((r) => r.ms)),
        nextMs: stats(list.map((r) => r.nextMs)),
        appMs: stats(list.map((r) => r.appMs)),
        generateParamsMs: stats(list.map((r) => r.generateParamsMs)),
        over2s: list.filter((r) => r.ms > 2000).length,
    });
    /** The transmit SSE stream stays open for minutes by design; it is not a request latency. */
    const isStream = (r) => r.path.includes("__transmit/events");
    const isApi = (r) => !isStream(r) && (r.path.startsWith("/api/") || r.path.startsWith("/__transmit"));
    const isAsset = (r) => r.path.startsWith("/_next/") || /\.(png|svg|ico|webp|jpg|css|js)$/.test(r.path.split("?")[0]);
    return { pages: pick(rows.filter((r) => !isApi(r) && !isAsset(r) && !isStream(r))), api: pick(rows.filter(isApi)) };
}

if (args.reparse) {
    const file = path.join(out, `dev-${app}.json`);
    const prev = JSON.parse(readFileSync(file, "utf8"));
    const lines = readFileSync(logFile, "utf8").split("\n").map(parseRequestLine).filter(Boolean);
    for (const phase of [prev.cold, prev.restart]) {
        for (const r of phase?.routes ?? []) {
            const matches = lines.filter((l) => decodeURI(l.path.split("?")[0]) === decodeURI(r.route.split("?")[0]));
            for (const key of ["cold", "warm"]) r[key].server = matches.shift() ?? null;
        }
    }
    prev.requests = requestSummary();
    writeJson(file, prev);
    process.exit(0);
}

await acquirePerfLock(`dev-loop ${app}`);
const { chromium } = await playwright();
const browser = await chromium.launch();
let server = null;
let stopSampler = () => undefined;
try {
    /** Next 16 keeps dev output in `.next/dev` (Turbopack's disk cache included), apart from a production build. */
    if (!args["keep-cache"]) rmSync(path.join(dir, ".next/dev"), { recursive: true, force: true });
    const cold = await start("cold");
    server = cold.server;
    stopSampler = sampleRss(server);
    report.cold.readyMs = cold.ready.ms;
    report.cold.readyLine = cold.ready.line;
    report.cold.rssAfterReadyMb = server.rss().totalMb;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
    if (app !== "web") {
        const t0 = performance.now();
        report.cold.signInMs = await signIn(await context.newPage(), app);
        report.cold.signInWallMs = Math.round(performance.now() - t0);
    }
    report.cold.routes = await routeRound(context, server, "cold");
    report.cold.rssAfterRoutesMb = server.rss().totalMb;
    report.cold.hmr = await hmr(context);
    console.log(`[cold] hmr edit→DOM ${report.cold.hmr.editToDomMs} ms, revert→DOM ${report.cold.hmr.revertToDomMs} ms`);
    report.cold.crawl = await crawl(context, server);
    await sleep(3000);
    const rss = server.rss();
    report.cold.rssAfterCrawlMb = rss.totalMb;
    report.cold.rssAfterCrawlMembers = rss.members;
    report.cold.peakRssMb = peakRss;
    report.cold.chunks = {
        client: dirStats(path.join(dir, ".next/dev/static/chunks")),
        server: dirStats(path.join(dir, ".next/dev/server/chunks")),
        cache: dirStats(path.join(dir, ".next/dev/cache")),
    };
    console.log(
        `[cold] crawl ${report.cold.crawl.visits} visits, ${report.cold.crawl.over2s} over 2 s, RSS ${rss.totalMb} MB (peak ${peakRss}), client chunks ${report.cold.chunks.client.files}`,
    );
    await context.close();
    stopSampler();
    await server.stop();
    server = null;

    if (!args["no-restart"]) {
        peakRss = 0;
        const warm = await start("restart");
        server = warm.server;
        stopSampler = sampleRss(server);
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
        report.restart = { readyMs: warm.ready.ms };
        if (app !== "web") report.restart.signInMs = await signIn(await ctx.newPage(), app);
        report.restart.routes = await routeRound(ctx, server, "restart");
        report.restart.rssAfterRoutesMb = server.rss().totalMb;
        report.restart.peakRssMb = peakRss;
        await ctx.close();
        stopSampler();
        await server.stop();
        server = null;
    }
} finally {
    restore();
    stopSampler();
    if (server) await server.stop();
    await browser.close();
    report.requests = requestSummary();
    writeJson(path.join(out, `dev-${app}.json`), report);
}
