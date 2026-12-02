#!/usr/bin/env node
/**
 * Runtime of the storefront's production build: Web Vitals per route on desktop and on a throttled
 * phone, server-cold and warm TTFB, payload sizes, and what the crawl costs the API and database.
 * Requires `build.mjs --app web` first and the perf API up.
 *
 *   node scripts/perf/runtime-web.mjs --out <dir> [--runs 3] [--phases cold,crawl,vitals,hydration,payloads] [--only /,product/]
 *
 * Phases (one `next start`, stopped at the end):
 * 1. server-cold: the first request for each of the 6 routes after start (Node fetch, TTFB + total),
 *    i.e. what the first visitor after a deploy gets from empty caches.
 * 2. crawl: 30 hard loads (desktop) that warm the caches; the API access log and the database
 *    statement stats (`pgss-web-crawl.json`) are taken over this phase.
 * 3. vitals: per route and profile, `--runs` fresh browser contexts (cold browser cache) plus one
 *    reload each (warm browser cache). Metrics come from the `web-vitals` library the storefront
 *    already ships (its IIFE build is injected before any page script): TTFB, FCP, LCP, CLS, INP.
 *    - desktop: 1440×900, no throttling.
 *    - mobile: Pixel 7, 150 ms RTT / 1.6 Mbps down / 750 kbps up, 4× CPU slowdown (Lighthouse's
 *      "slow 4G" mobile profile).
 *    Paint metrics are read once the network is idle and before any input (LCP stops at the first
 *    input); then one synthetic tap gives "INP after load". On mobile each run adds a fresh context
 *    whose tap lands at first contentful paint, i.e. during hydration ("hydration INP"). INP is a
 *    lab proxy from one tap, not field INP.
 * 4. payloads: HTML (raw, gzip) and the RSC flight response a client navigation downloads.
 *
 * `next start` in production refuses local-IP image sources, and the perf stack serves media from the
 * spin's MinIO on localhost, so `images.dangerouslyAllowLocalIP` is forced on in `next.config.ts` for
 * the duration of the run and restored afterwards (the same local deviation as docs/performance.md
 * §1.1); it does not change the build.
 *
 * Writes `<out>/runtime-web.json`, `<out>/pgss-web-crawl.json` and `<out>/runtime-web.log`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { hydrationInitScript, measureHydrationInp, topScripts } from "../../apps/web/scripts/hydration-inp.mjs";

import {
    APP_DIR,
    HOSTS,
    acquirePerfLock,
    baseUrl,
    gzipSize,
    machine,
    median,
    outDir,
    parseArgs,
    playwright,
    readState,
    sleep,
    startNextProduction,
    stats,
    writeJson,
} from "./lib.mjs";
import { routesFor } from "./routes.mjs";

const args = parseArgs();
const out = outDir(args);
const state = readState(args);
/** `--only <part,…>` narrows the vitals / hydration / payload routes to those whose decoded path contains a part (`/` alone is the home). */
const only = args.only ? String(args.only).split(",") : null;
const pick = (list) =>
    only ? list.filter((r) => only.some((part) => (part === "/" ? r === "/" : decodeURI(r).includes(part)))) : list;
const allRoutes = routesFor("web", state.fixtures);
const routes = { ...allRoutes, vitals: pick(allRoutes.vitals), rsc: pick(allRoutes.rsc) };
const runs = Number(args.runs ?? 3);
const dir = APP_DIR("web");
const base = baseUrl("web");
const stack = (...argv) =>
    execFileSync("node", [path.join(import.meta.dirname, "stack.mjs"), ...argv, "--out", out], { stdio: "inherit" });
if (!existsSync(path.join(dir, ".next/BUILD_ID")))
    throw new Error("no production build in apps/web/.next — run build.mjs --app web");

await acquirePerfLock("runtime-web");
const configFile = path.join(dir, "next.config.ts");
const configOriginal = readFileSync(configFile, "utf8");
const restoreConfig = () => {
    if (readFileSync(configFile, "utf8") !== configOriginal) writeFileSync(configFile, configOriginal);
};
process.on("SIGINT", () => {
    restoreConfig();
    process.exit(130);
});
const flag = 'dangerouslyAllowLocalIP: process.env.NODE_ENV !== "production",';
if (!configOriginal.includes(flag)) throw new Error(`next.config.ts no longer contains \`${flag}\`; update runtime-web.mjs`);
writeFileSync(configFile, configOriginal.replace(flag, "dangerouslyAllowLocalIP: true,"));

const vitalsLib = readFileSync(path.join(dir, "node_modules/web-vitals/dist/web-vitals.iife.js"), "utf8");
const INIT = `${vitalsLib}
;(() => {
  const wv = (window.__wv = {});
  const put = (m) => { wv[m.name] = m.value; if (m.name === "LCP") wv.lcpEl = m.entries?.at(-1)?.element?.tagName ?? null; };
  const o = { reportAllChanges: true };
  webVitals.onTTFB(put, o); webVitals.onFCP(put, o); webVitals.onLCP(put, o); webVitals.onCLS(put, o);
  webVitals.onINP(put, { reportAllChanges: true, durationThreshold: 16 });
})();`;

const HYDRATION_INIT = hydrationInitScript();
/** `--phases cold,crawl,vitals,hydration,payloads` runs a subset (default: all). */
const phases = new Set(String(args.phases ?? "cold,crawl,vitals,hydration,payloads").split(","));

const logFile = path.join(out, "runtime-web.log");
rmSync(logFile, { force: true });
const report = { app: "web", host: HOSTS.web, machine: machine(), runs };
/** Behind the edge emulator unless `--no-edge` (`edge-proxy.mjs`). */
report.edge = !args["no-edge"];
const server = startNextProduction({ app: "web", logFile, edge: report.edge });
const { chromium, devices } = await playwright();
const browser = await chromium.launch();

async function fetchTiming(route) {
    const t0 = performance.now();
    const res = await fetch(`${base}${route}`, { headers: { "accept-encoding": "identity" }, redirect: "manual" });
    const reader = res.body.getReader();
    const first = await reader.read();
    const ttfb = performance.now() - t0;
    const chunks = [first.value ?? new Uint8Array()];
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
    }
    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return {
        status: res.status,
        ttfbMs: Math.round(ttfb),
        totalMs: Math.round(performance.now() - t0),
        rawKb: Math.round(buf.length / 102.4) / 10,
        gzipKb: Math.round(gzipSize(buf) / 102.4) / 10,
    };
}

async function throttle(page, profile) {
    if (profile !== "mobile") return;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 150,
        downloadThroughput: (1.6 * 1024 * 1024) / 8,
        uploadThroughput: (750 * 1024) / 8,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
}

/** One page view with Web Vitals, transfer sizes and request counts. */
async function view(context, route, profile) {
    const page = await context.newPage();
    await throttle(page, profile);
    const requests = [];
    page.on("requestfinished", async (r) => {
        const sizes = await r.sizes().catch(() => null);
        requests.push({ type: r.resourceType(), bytes: sizes ? sizes.responseBodySize + sizes.responseHeadersSize : 0 });
    });
    await page.goto(`${base}${route}`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
    await sleep(500);
    /** LCP stops at the first input, so the paint metrics are read before the tap. */
    const paint = await page.evaluate(() => ({ ...window.__wv }));
    await page.mouse.click(5, 300).catch(() => undefined);
    await sleep(300);
    /** A hidden page finalizes CLS and INP in web-vitals. */
    await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await sleep(100);
    const wv = {
        ...(await page.evaluate(() => window.__wv ?? {})),
        TTFB: paint.TTFB,
        FCP: paint.FCP,
        LCP: paint.LCP,
        lcpEl: paint.lcpEl,
    };
    const nav = await page.evaluate(() => {
        const n = performance.getEntriesByType("navigation")[0];
        return {
            htmlWireBytes: n?.encodedBodySize ?? null,
            domContentLoaded: n?.domContentLoadedEventEnd ?? null,
            load: n?.loadEventEnd ?? null,
        };
    });
    await page.close();
    const js = requests.filter((r) => r.type === "script");
    return {
        ttfb: wv.TTFB ?? null,
        fcp: wv.FCP ?? null,
        lcp: wv.LCP ?? null,
        lcpEl: wv.lcpEl ?? null,
        cls: wv.CLS ?? 0,
        inp: wv.INP ?? null,
        dcl: nav.domContentLoaded,
        load: nav.load,
        htmlWireKb: nav.htmlWireBytes === null ? null : Math.round(nav.htmlWireBytes / 102.4) / 10,
        requests: requests.length,
        jsKb: Math.round(js.reduce((s, r) => s + r.bytes, 0) / 102.4) / 10,
        totalKb: Math.round(requests.reduce((s, r) => s + r.bytes, 0) / 102.4) / 10,
    };
}

/**
 * Hydration INP, the round's one method (`apps/web/scripts/hydration-inp.mjs`, B0): repeated taps on
 * a non-interactive point from first contentful paint until the page has loaded and settled, at the
 * profile's throttling; INP is the slowest tap, with its LoAF attribution. The first run of each
 * route keeps a gzipped Chrome trace in `<out>/traces/`.
 */
async function hydrationTap(route, device, profile, run) {
    const context = await browser.newContext({ ...device, locale: "fa-IR" });
    await context.addInitScript(HYDRATION_INIT);
    const page = await context.newPage();
    await throttle(page, profile);
    const tracePath =
        run === 0 && !args["no-trace"]
            ? path.join(out, "traces", `hydration-${profile}-${routeLabel(route)}.json.gz`)
            : undefined;
    if (tracePath) mkdirSync(path.dirname(tracePath), { recursive: true });
    const r = await measureHydrationInp(page, {
        url: `${base}${route}`,
        touch: profile === "mobile",
        browser,
        tracePath,
    });
    await context.close();
    return r;
}

/** A file-name-safe label for a route. */
const routeLabel = (route) =>
    decodeURI(route)
        .replace(/^\//, "")
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .slice(0, 40) || "home";

const summarize = (rows) => {
    const keys = ["ttfb", "fcp", "lcp", "cls", "inp", "dcl", "load", "htmlWireKb", "requests", "jsKb", "totalKb"];
    const o = Object.fromEntries(keys.map((k) => [k, median(rows.map((r) => r[k]))]));
    o.cls = o.cls === null ? null : Math.round(o.cls * 10000) / 10000;
    o.lcpEl = rows.at(-1)?.lcpEl ?? null;
    return o;
};

try {
    const ready = await server.ready;
    report.readyMs = ready.ms;
    report.rssAfterReadyMb = server.rss().totalMb;

    /** Every run starts from empty API caches (`--warm-api` keeps them), so the crawl's API and DB cost is comparable. */
    if (!args["warm-api"]) stack("api-cold");

    if (phases.has("cold")) {
        /** Phase 1: server-cold first requests. */
        report.serverCold = [];
        for (const route of routes.vitals) {
            const r = await fetchTiming(route);
            report.serverCold.push({ route, ...r });
            console.log(
                `server-cold ${route}: ${r.status} ttfb ${r.ttfbMs} ms, total ${r.totalMs} ms, ${r.rawKb} KB (${r.gzipKb} gz)`,
            );
        }
    }

    if (phases.has("crawl")) {
        /** Phase 2: crawl (warms caches; API + DB cost). */
        stack("pgss-reset");
        const accessLog = state.env.accessLog;
        const lines = () => (existsSync(accessLog) ? readFileSync(accessLog, "utf8").split("\n").filter(Boolean) : []);
        const mark = lines().length;
        const crawlCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
        const crawlRows = [];
        for (const route of routes.crawl) {
            const page = await crawlCtx.newPage();
            const t0 = performance.now();
            const res = await page.goto(`${base}${route}`, { waitUntil: "load", timeout: 120_000 }).catch(() => null);
            crawlRows.push({ route, status: res?.status() ?? null, loadMs: Math.round(performance.now() - t0) });
            await page.close();
        }
        await crawlCtx.close();
        await sleep(1000);
        const api = lines()
            .slice(mark)
            .map((l) => JSON.parse(l));
        const byRoute = {};
        for (const l of api) byRoute[l.route] = (byRoute[l.route] ?? 0) + 1;
        report.crawl = {
            visits: crawlRows.length,
            load: stats(crawlRows.map((r) => r.loadMs)),
            apiCalls: api.length,
            apiCallsPerVisit: Math.round((api.length / crawlRows.length) * 10) / 10,
            apiCacheHits: api.filter((l) => l.cache === "hit").length,
            apiMs: stats(api.map((l) => l.ms)),
            apiTopRoutes: Object.entries(byRoute)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 15)
                .map(([route, calls]) => ({ route, calls })),
            rows: crawlRows,
        };
        stack("pgss-top", "--label", "web-crawl");
        report.rssAfterCrawlMb = server.rss().totalMb;
        console.log(
            `crawl: ${crawlRows.length} visits, load p50 ${report.crawl.load.p50} ms, ${api.length} API calls (${report.crawl.apiCacheHits} cache hits)`,
        );
    }

    if (phases.has("vitals")) {
        /** Phase 3: vitals. */
        report.vitals = {};
        for (const profile of ["desktop", "mobile"]) {
            const device = profile === "mobile" ? devices["Pixel 7"] : { viewport: { width: 1440, height: 900 } };
            report.vitals[profile] = [];
            for (const route of routes.vitals) {
                const cold = [];
                const warm = [];
                for (let i = 0; i < runs; i += 1) {
                    const context = await browser.newContext({ ...device, locale: "fa-IR" });
                    await context.addInitScript(INIT);
                    cold.push(await view(context, route, profile));
                    warm.push(await view(context, route, profile));
                    await context.close();
                }
                const row = {
                    route,
                    cold: summarize(cold),
                    warm: summarize(warm),
                    samples: { cold, warm },
                };
                report.vitals[profile].push(row);
                console.log(
                    `${profile} ${decodeURI(route)}: TTFB ${row.cold.ttfb} FCP ${row.cold.fcp} LCP ${row.cold.lcp} (warm ${row.warm.lcp}) CLS ${row.cold.cls} INP ${row.cold.inp} JS ${row.cold.jsKb} KB`,
                );
            }
        }
    }

    /** Phase 3b: hydration INP (B0's method), on the throttled phone only. */
    if (phases.has("hydration")) {
        report.hydration = [];
        for (const route of routes.vitals) {
            const samples = [];
            for (let i = 0; i < runs; i += 1) samples.push(await hydrationTap(route, devices["Pixel 7"], "mobile", i));
            const valid = samples.filter((x) => !x.navigated && x.inp !== null);
            const worst = valid.toSorted((a, b) => b.inp - a.inp)[0] ?? null;
            const row = {
                route,
                inp: median(valid.map((x) => x.inp)),
                inputDelay: median(valid.map((x) => x.attribution?.inputDelay)),
                processing: median(valid.map((x) => x.attribution?.processing)),
                presentation: median(valid.map((x) => x.attribution?.presentation)),
                loafBlockingMs: median(valid.map((x) => x.loafBlockingMs)),
                loafMaxMs: median(valid.map((x) => x.loafMaxMs)),
                taps: median(valid.map((x) => x.taps)),
                discarded: samples.length - valid.length,
                worstInteractionLoaf: worst?.attribution?.loaf ?? [],
                topScripts: topScripts(valid.flatMap((x) => x.attribution?.loaf ?? [])),
                samples,
            };
            report.hydration.push(row);
            console.log(
                `hydration ${decodeURI(route)}: INP ${row.inp} (delay ${row.inputDelay}, processing ${row.processing}, presentation ${row.presentation}), LoAF blocking ${row.loafBlockingMs} ms, max frame ${row.loafMaxMs} ms, ${row.taps} taps, ${row.discarded} discarded`,
            );
        }
    }

    if (phases.has("payloads")) {
        /** Phase 4: payloads (HTML + the RSC response of a client navigation). */
        report.payloads = [];
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
        for (const route of routes.rsc) {
            const html = await fetchTiming(route);
            const p = await ctx.newPage();
            /**
             * The flight response for the route: the navigation's own request, or, when the page was
             * already prefetched in full (the home page is), the prefetch response the router reuses.
             */
            const seen = [];
            p.on("response", (r) => {
                const h = r.request().headers();
                if (h.rsc === "1" && decodeURI(new URL(r.url()).pathname) === decodeURI(route.split("?")[0]))
                    seen.push({ r, prefetch: Boolean(h["next-router-prefetch"]), t: performance.now() });
            });
            await p.goto(`${base}/login`, { waitUntil: "load" });
            await p.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
            const n0 = performance.now();
            await p.evaluate((href) => window.next?.router?.push(href), route);
            await p
                .waitForURL((u) => decodeURI(u.pathname) === decodeURI(route.split("?")[0]), { timeout: 30_000 })
                .catch(() => undefined);
            const deadline = performance.now() + 5_000;
            while (!seen.some((x) => !x.prefetch && x.t >= n0) && performance.now() < deadline) await sleep(50);
            const pick = seen.find((x) => !x.prefetch && x.t >= n0) ?? seen.filter((x) => x.prefetch).at(-1) ?? null;
            let rsc = null;
            if (pick) {
                const body = await pick.r.body().catch(() => Buffer.alloc(0));
                rsc = {
                    status: pick.r.status(),
                    fromPrefetch: pick.prefetch,
                    ms: pick.prefetch ? null : Math.round(pick.t - n0),
                    rawKb: Math.round(body.length / 102.4) / 10,
                    gzipKb: Math.round(gzipSize(body) / 102.4) / 10,
                };
            }
            await p.close();
            report.payloads.push({ route, html, rsc });
            console.log(
                `payload ${decodeURI(route)}: html ${html.rawKb} KB (${html.gzipKb} gz), rsc ${rsc?.rawKb ?? "?"} KB (${rsc?.gzipKb ?? "?"} gz)`,
            );
        }
        await ctx.close();
    }

    report.rssAtEndMb = server.rss().totalMb;
} finally {
    await browser.close();
    await server.stop();
    restoreConfig();
    writeJson(path.join(out, "runtime-web.json"), report);
}
