#!/usr/bin/env node
/**
 * Storefront performance probe (dev script, not CI). Drives a real browser against a running shop
 * and writes one JSON report, so a before/after pair can be diffed with `--compare`.
 *
 *   node apps/web/scripts/perf-measure.mjs --base https://electro.web.local.raayti.localhost:13143 \
 *       [--routes /,/products,/category/<slug>,/product/<slug>,/deals,/cart] [--runs 3] \
 *       [--device desktop|mobile] [--throttle] [--api-log <ndjson>] [--trace] [--label before] [--out <dir>]
 *   node apps/web/scripts/perf-measure.mjs --compare before.json after.json
 *
 * Per route, cold (fresh context) and warm (same context, second load): TTFB, FCP, LCP, CLS,
 * script/total transfer bytes, request count; then hydration INP in fresh contexts with the round's
 * one method (`hydration-inp.mjs`: taps during hydration, the slowest one with its LoAF attribution;
 * `--throttle` adds 4× CPU to the network profile, as the round measures it). Then a
 * navigation tour through the routes with client-side clicks and back/forward: time to the new URL's
 * content, requests issued per navigation (RSC payloads separately), and whether a route-level
 * skeleton (`[aria-busy=true]`) or any shimmer (`.animate-shimmer`) was painted. `--api-log` points at
 * an ndjson file the server appends `{t, ms, url}` lines to (see docs/performance.md, "Measuring"); the
 * API writes exactly that shape (plus `cache`, `trx`, `route`, `status`) to `API_ACCESS_LOG_FILE`;
 * the report then counts API calls and their time per page load.
 *
 * `@playwright/test` resolves from the repo root, like `native-feel.mjs`. Exit code 0 on success.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = parseArgs(process.argv.slice(2));

if (args.compare) {
    compare(args.compare, args._[0]);
    process.exit(0);
}

const { chromium, devices } = await import("@playwright/test");
const { hydrationInitScript, measureHydrationInp, topScripts } = await import("./hydration-inp.mjs");

const base = (args.base ?? "").replace(/\/+$/, "");
if (!base) {
    console.error("--base <shop url> is required");
    process.exit(2);
}
const routes = (args.routes ?? "/,/products,/deals,/cart")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
const runs = Number(args.runs ?? 3);
const outDir = args.out ?? path.resolve("perf-out");
const label = args.label ?? new Date().toISOString().replace(/[:.]/g, "-");
const device = args.device === "mobile" ? devices["Pixel 7"] : { viewport: { width: 1440, height: 900 } };
mkdirSync(outDir, { recursive: true });

/** Collects paint/layout/event metrics inside the page; read back through `window.__perf`. */
const INIT = `(() => {
  const perf = { lcp: null, cls: 0, fcp: null, busySeen: false, shimmerSeen: false };
  window.__perf = perf;
  const po = (type, cb, opts = {}) => { try { new PerformanceObserver((l) => l.getEntries().forEach(cb)).observe({ type, buffered: true, ...opts }); } catch {} };
  po("largest-contentful-paint", (e) => { perf.lcp = e.startTime; perf.lcpEl = (e.element && (e.element.tagName + (e.element.getAttribute("src") ? "[img]" : ""))) || null; });
  po("layout-shift", (e) => { if (!e.hadRecentInput) perf.cls += e.value; });
  po("paint", (e) => { if (e.name === "first-contentful-paint") perf.fcp = e.startTime; });
  const watch = () => {
    const check = () => {
      if (document.querySelector('[aria-busy="true"]')) perf.busySeen = true;
      if (document.querySelector(".animate-shimmer")) perf.shimmerSeen = true;
    };
    check();
    new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.documentElement) watch(); else document.addEventListener("DOMContentLoaded", watch);
})();`;

function readApiLog(file, from, to) {
    if (!file || !existsSync(file)) return null;
    const rows = readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => {
            try {
                return JSON.parse(line);
            } catch {
                return null;
            }
        })
        .filter((row) => row && row.t >= from && row.t <= to);
    const byPath = {};
    for (const row of rows) {
        const key = row.url.split("?")[0];
        byPath[key] = (byPath[key] ?? 0) + 1;
    }
    return {
        calls: rows.length,
        totalMs: rows.reduce((sum, row) => sum + row.ms, 0),
        slowestMs: rows.reduce((max, row) => Math.max(max, row.ms), 0),
        /** The API's own access log (`API_ACCESS_LOG_FILE`) adds the cache outcome and whether a DB transaction ran. */
        cacheHits: rows.filter((row) => row.cache === "hit").length,
        dbTransactions: rows.filter((row) => row.trx === true).length,
        byPath,
    };
}

/**
 * `--throttle` emulates a mid mobile link (150ms RTT, 1.6 Mbps down, 750 kbps up) through CDP; `cpu`
 * adds the 4× CPU slowdown (the hydration INP pass).
 */
async function throttle(context, page, { cpu = false } = {}) {
    if (!args.throttle) return;
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 150,
        downloadThroughput: (1.6 * 1024 * 1024) / 8,
        uploadThroughput: (750 * 1024) / 8,
    });
    if (cpu) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
}

/** Hydration INP of one fresh visit (`hydration-inp.mjs`). */
async function hydrationOnce(url) {
    const context = await browser.newContext({ ...device, ignoreHTTPSErrors: true });
    await context.addInitScript(hydrationInitScript());
    const page = await context.newPage();
    await throttle(context, page, { cpu: true });
    const result = await measureHydrationInp(page, { url, touch: args.device === "mobile" });
    await context.close();
    return result;
}

async function loadOnce(context, url, tag) {
    const page = await context.newPage();
    await throttle(context, page);
    const requests = [];
    page.on("requestfinished", async (request) => {
        const sizes = await request.sizes().catch(() => null);
        requests.push({
            url: request.url(),
            type: request.resourceType(),
            bytes: sizes ? sizes.responseBodySize + sizes.responseHeadersSize : 0,
        });
    });
    const started = Date.now();
    await page.goto(url, { waitUntil: "load", timeout: 60_000 });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
    const nav = await page.evaluate(() => {
        const n = performance.getEntriesByType("navigation")[0];
        return n
            ? {
                  ttfb: n.responseStart - n.requestStart,
                  responseEnd: n.responseEnd,
                  domContentLoaded: n.domContentLoadedEventEnd,
                  load: n.loadEventEnd,
                  htmlBytes: n.encodedBodySize,
                  serverTiming: n.serverTiming?.map((s) => `${s.name}:${s.duration}`),
              }
            : null;
    });
    const metrics = await page.evaluate(() => window.__perf);
    const ended = Date.now();
    if (args.screenshots !== "false")
        await page.screenshot({ path: path.join(outDir, `${label}-${tag}.png`) }).catch(() => undefined);
    await page.close();
    const scripts = requests.filter((r) => r.type === "script");
    return {
        ...nav,
        lcp: metrics?.lcp ?? null,
        lcpEl: metrics?.lcpEl ?? null,
        fcp: metrics?.fcp ?? null,
        cls: Number((metrics?.cls ?? 0).toFixed(4)),
        requests: requests.length,
        scripts: scripts.length,
        scriptBytes: scripts.reduce((s, r) => s + r.bytes, 0),
        totalBytes: requests.reduce((s, r) => s + r.bytes, 0),
        images: requests.filter((r) => r.type === "image").length,
        api: readApiLog(args["api-log"], started - 50, ended),
    };
}

function median(values) {
    const sorted = values.filter((v) => typeof v === "number").sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function summarize(samples) {
    const keys = ["ttfb", "fcp", "lcp", "cls", "requests", "scriptBytes", "totalBytes", "htmlBytes"];
    const out = Object.fromEntries(keys.map((k) => [k, median(samples.map((s) => s[k]))]));
    out.apiCalls = median(samples.map((s) => s.api?.calls));
    out.apiMs = median(samples.map((s) => s.api?.totalMs));
    out.apiByPath = samples.at(-1)?.api?.byPath ?? null;
    out.lcpEl = samples.at(-1)?.lcpEl ?? null;
    return out;
}

const browser = await chromium.launch();
const report = { label, base, device: args.device ?? "desktop", at: new Date().toISOString(), routes: {}, tour: [] };

for (const route of routes) {
    const cold = [];
    const warm = [];
    for (let i = 0; i < runs; i += 1) {
        const context = await browser.newContext({ ...device, ignoreHTTPSErrors: true });
        await context.addInitScript(INIT);
        cold.push(await loadOnce(context, base + route, `${slug(route)}-cold-${i}`));
        warm.push(await loadOnce(context, base + route, `${slug(route)}-warm-${i}`));
        await context.close();
    }
    const hydration = [];
    for (let i = 0; i < runs; i += 1) hydration.push(await hydrationOnce(base + route));
    const valid = hydration.filter((h) => !h.navigated && h.inp !== null);
    report.routes[route] = {
        cold: summarize(cold),
        warm: summarize(warm),
        hydration: {
            inp: median(valid.map((h) => h.inp)),
            inputDelay: median(valid.map((h) => h.attribution?.inputDelay)),
            loafBlockingMs: median(valid.map((h) => h.loafBlockingMs)),
            topScripts: topScripts(valid.flatMap((h) => h.attribution?.loaf ?? [])),
            discarded: hydration.length - valid.length,
        },
    };
    console.log(route, JSON.stringify(report.routes[route]));
}

/** Navigation tour: client-side clicks between the routes, then back and forward through them. */
{
    const context = await browser.newContext({ ...device, ignoreHTTPSErrors: true });
    await context.addInitScript(INIT);
    if (args.trace) await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    await throttle(context, page);
    const issued = [];
    page.on("request", (request) => issued.push({ url: request.url(), t: Date.now() }));
    await page.goto(base + routes[0], { waitUntil: "load" });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);

    const step = async (name, act, expectPath) => {
        await page.evaluate(() => {
            window.__perf.busySeen = !!document.querySelector('[aria-busy="true"]') && false;
            window.__perf.shimmerSeen = false;
        });
        const mark = issued.length;
        const t0 = Date.now();
        await act();
        await page.waitForURL((u) => decodeURI(u.pathname) === decodeURI(expectPath), { timeout: 30_000 }).catch(() => undefined);
        const urlAt = Date.now() - t0;
        await page
            .waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 30_000 })
            .catch(() => undefined);
        const settledAt = Date.now() - t0;
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
        const seen = await page.evaluate(() => ({ busy: window.__perf.busySeen, shimmer: window.__perf.shimmerSeen }));
        const reqs = issued.slice(mark);
        const row = {
            name,
            urlMs: urlAt,
            contentMs: settledAt,
            requests: reqs.length,
            rsc: reqs.filter((r) => /[?&]_rsc=/.test(r.url) || r.url.includes("__flight")).length,
            api: reqs.filter((r) => new URL(r.url).pathname.startsWith("/api/")).length,
            skeleton: seen.busy,
            shimmer: seen.shimmer,
        };
        report.tour.push(row);
        console.log("tour", JSON.stringify(row));
        await page
            .screenshot({ path: path.join(outDir, `${label}-tour-${report.tour.length}-${slug(name)}.png`) })
            .catch(() => undefined);
    };

    const clickTo = (target) => async () => {
        const link = page.locator(`a[href="${target}"]`).filter({ visible: true }).first();
        if (await link.count())
            await link.click({ timeout: 5_000 }).catch(() => page.evaluate((href) => window.next?.router?.push(href), target));
        else await page.evaluate((href) => window.next?.router?.push(href), target);
    };

    const visited = [routes[0]];
    for (const route of routes.slice(1)) {
        await step(`click ${visited.at(-1)} → ${route}`, clickTo(route), route);
        visited.push(route);
    }
    for (let i = visited.length - 2; i >= 0; i -= 1) await step(`back → ${visited[i]}`, () => page.goBack(), visited[i]);
    for (let i = 1; i < visited.length; i += 1) await step(`forward → ${visited[i]}`, () => page.goForward(), visited[i]);
    /** A revisit by a fresh click (not history): the owner's "/products → home shows a skeleton" case. */
    await step(`click → ${routes[0]} (revisit)`, clickTo(routes[0]), routes[0]);
    if (routes.includes("/products")) await step("click → /products (revisit)", clickTo("/products"), "/products");

    if (args.trace) await context.tracing.stop({ path: path.join(outDir, `${label}-tour-trace.zip`) });
    await context.close();
}

await browser.close();
const file = path.join(outDir, `${label}.json`);
writeFileSync(file, JSON.stringify(report, null, 2));
console.log(`report: ${file}`);

function slug(value) {
    return value.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
}

function parseArgs(argv) {
    const out = { _: [] };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (!arg.startsWith("--")) {
            out._.push(arg);
            continue;
        }
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith("--")) out[key] = true;
        else {
            out[key] = next;
            i += 1;
        }
    }
    return out;
}

/** Print a before → after table of the medians (cold and warm) and the tour. */
function compare(beforeFile, afterFile) {
    const before = JSON.parse(readFileSync(beforeFile, "utf8"));
    const after = JSON.parse(readFileSync(afterFile, "utf8"));
    const fields = ["ttfb", "lcp", "cls", "scriptBytes", "requests", "apiCalls", "apiMs"];
    for (const route of Object.keys(before.routes)) {
        for (const phase of ["cold", "warm"]) {
            const b = before.routes[route]?.[phase] ?? {};
            const a = after.routes[route]?.[phase] ?? {};
            const cells = fields.map((f) => `${f} ${fmt(b[f])}→${fmt(a[f])}`);
            console.log(`${route} [${phase}] ${cells.join("  ")}`);
        }
        console.log(
            `${route} [hydration INP] ${fmt(before.routes[route]?.hydration?.inp)}→${fmt(after.routes[route]?.hydration?.inp)}`,
        );
    }
    for (const row of before.tour) {
        const match = after.tour.find((r) => r.name === row.name);
        console.log(
            `${row.name}: ${row.contentMs}ms→${match?.contentMs ?? "?"}ms, req ${row.requests}→${match?.requests ?? "?"}, skeleton ${row.skeleton}→${match?.skeleton ?? "?"}`,
        );
    }
}

function fmt(value) {
    if (value === null || value === undefined) return "–";
    return typeof value === "number" ? String(Math.round(value * 1000) / 1000) : String(value);
}
