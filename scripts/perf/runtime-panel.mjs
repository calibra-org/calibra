#!/usr/bin/env node
/**
 * Runtime of a production build of an operator panel (shop admin or platform console), the way an
 * owner or operator uses it all day. Requires `build.mjs --app <app>` first and the perf API up.
 *
 *   node scripts/perf/runtime-panel.mjs --app admin|platform --out <dir> [--runs 3] [--samples 30]
 *
 * Phases (one `next start` on the app's perf port, stopped at the end):
 * 1. crawl: sign in, then 30 hard page loads (`routes.mjs` crawl list), each waited until it settles.
 *    The API's access log over this phase picks the "top 15 endpoints" below, and the database
 *    statement stats (`stack.mjs pgss-*`) cover crawl + navigation + lists.
 * 2. navigation: a loop over 8 pages by clicking the sidebar link (client navigation), twice: the
 *    first round is a first visit, the second a revisit. Per step: time until the URL changes, time
 *    until the page settles (no skeleton, no `aria-busy`, no BFF request in flight for 300 ms), and
 *    the RSC / BFF requests it issued.
 * 3. lists: hard load of each list page, `--runs` times: TTFB, FCP and time to the first data row.
 * 4. payloads: HTML and RSC (`RSC: 1`) response size (raw and gzip) and time for key routes.
 * 5. API latency: the 15 most-called GET endpoints of phase 1, `--samples` sequential calls each,
 *    straight to the API (bearer + tenant header) and through the panel's BFF route handler.
 * 6. interactions: per-interaction latency from the Event Timing API (the same entries INP is made
 *    of: input delay + handler time + time to the next paint), plus the wall time until the UI shows
 *    the result, `--runs` times on desktop and at 4× CPU slowdown. Admin: select-all on products, a
 *    tab switch on orders, typing 6 characters into the product search, opening quick edit. Console:
 *    typing into the tenants search, a tab switch on billing.
 * 7. throttled: the lists of phase 3 (first three) and one navigation round, on the Pixel-7-like
 *    profile `runtime-web.mjs` uses (150 ms RTT, 1.6 Mbps down, 750 kbps up, 4× CPU).
 * 8. session: the script bytes (on the wire) a fresh browser downloads over 10 navigations: one hard
 *    load of the first `nav` route, then 9 sidebar clicks.
 *
 * 9. heavy: hard loads of the pages with a lazily loaded heavy part (charts, the rich-text editor):
 *    time until that part is drawn; `heavy-throttled` does the same on the throttled profile.
 *
 * `--phases crawl,nav,lists,payloads,api,interactions,throttled,session,heavy` runs a subset (default: all);
 * `api` needs `crawl` (it picks the endpoints from the crawl's access log).
 *
 * "Settled" counts the panel's own skeletons (`[data-slot=skeleton]`, `[aria-busy=true]`) inside
 * `<main>` that are on screen (a lazy widget parked below the fold does not count) and BFF calls (`/api/admin/<shop>/*`, `/api/platform/*`); the transmit SSE stream is ignored.
 * Writes `<out>/runtime-<app>.json`, `<out>/pgss-<app>-crawl.json` and `<out>/runtime-<app>.log`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import {
    APP_DIR,
    HOSTS,
    PORTS,
    SHOP,
    acquirePerfLock,
    baseUrl,
    bffPrefixFor,
    cookieHeader,
    gzipSize,
    machine,
    median,
    outDir,
    parseArgs,
    playwright,
    readState,
    shopPath,
    signIn,
    sleep,
    startNextProduction,
    stats,
    writeJson,
} from "./lib.mjs";
import { routesFor } from "./routes.mjs";

const args = parseArgs();
const app = args.app;
if (!["admin", "platform"].includes(app)) {
    console.error("--app admin|platform is required");
    process.exit(2);
}
const out = outDir(args);
const state = readState(args);
const routes = routesFor(app, state.fixtures);
const runs = Number(args.runs ?? 3);
const samples = Number(args.samples ?? 30);
const ALL_PHASES = [
    "crawl",
    "nav",
    "lists",
    "payloads",
    "api",
    "interactions",
    "throttled",
    "session",
    "heavy",
    "heavy-throttled",
];
const phases = new Set(args.phases ? String(args.phases).split(",") : ALL_PHASES);
const outName = args.label ? `runtime-${app}-${args.label}` : `runtime-${app}`;
const dir = APP_DIR(app);
/** The admin BFF carries the shop in its path (`/api/admin/<shop>/…`). */
const bffPrefix = bffPrefixFor(app);
const apiPrefix = app === "admin" ? "/api/v1/admin/" : "/api/v1/platform/";
const accessLog = state.env.accessLog;
const stack = (...argv) =>
    execFileSync("node", [path.join(import.meta.dirname, "stack.mjs"), ...argv, "--out", out], { stdio: "inherit" });

if (!existsSync(path.join(dir, ".next/BUILD_ID")))
    throw new Error(`no production build in ${dir}/.next — run build.mjs --app ${app}`);
const logFile = path.join(out, `${outName}.log`);
rmSync(logFile, { force: true });
const report = { app, host: HOSTS[app], machine: machine(), phases: [...phases] };

await acquirePerfLock(`runtime-panel ${app}`);
/** Behind the edge emulator unless `--no-edge` (`edge-proxy.mjs`). */
report.edge = !args["no-edge"];
const server = startNextProduction({ app, logFile, edge: report.edge });
const { chromium } = await playwright();
const browser = await chromium.launch();

/** In-flight BFF requests per page (with their start time), for the settle check. */
function track(page) {
    const inflight = new Map();
    const log = [];
    const isBff = (url) => new URL(url).pathname.startsWith(bffPrefix) && !url.includes("__transmit");
    page.on("request", (r) => {
        const t = performance.now();
        const h = r.headers();
        log.push({
            t,
            url: r.url(),
            rsc: h.rsc === "1" || /[?&]_rsc=/.test(r.url()),
            prefetch: h["next-router-prefetch"] !== undefined,
            bff: isBff(r.url()),
        });
        if (isBff(r.url())) inflight.set(r, t);
    });
    const done = (r) => inflight.delete(r);
    const prefetchBytes = { total: 0 };
    page.on("requestfinished", (r) => {
        done(r);
        if (r.headers()["next-router-prefetch"] === undefined) return;
        r.sizes()
            .then((sz) => {
                prefetchBytes.total += sz.responseBodySize;
            })
            .catch(() => undefined);
    });
    page.on("requestfailed", done);
    return { inflight, log, prefetchBytes };
}

/**
 * Resolves when `<main>` shows no skeleton / busy marker and no BFF call started since `t0` has been
 * in flight for 300 ms (cap 30 s; `null` then, with the reason kept in `lastBusy`).
 */
let lastBusy = null;
async function settle(page, tracker, t0, quietMs = 300) {
    let quietSince = null;
    const deadline = performance.now() + 30_000;
    const pending = () => [...tracker.inflight.entries()].filter(([, t]) => t >= t0 - 50);
    while (performance.now() < deadline) {
        const probe = await page
            .evaluate(() => {
                const main = document.querySelector("main") ?? document.body;
                /** On screen only: a placeholder parked below the fold on purpose (a lazy widget) is not something the user waits for. */
                const visible = (el) => {
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
                };
                const skel = [...main.querySelectorAll('[data-slot="skeleton"], [aria-busy="true"]')].filter(visible);
                const text = (main.innerText ?? "").trim().length;
                return {
                    busy: skel.length > 0 || text === 0,
                    skeletons: skel.slice(0, 3).map((el) => el.outerHTML.slice(0, 160)),
                    text,
                };
            })
            .catch((error) => ({ busy: true, error: error.message.split("\n")[0] }));
        const busy = probe.busy;
        const open = pending();
        lastBusy = { ...probe, pending: open.map(([r]) => r.url()) };
        const idle = !busy && open.length === 0;
        if (idle) {
            quietSince ??= performance.now();
            if (performance.now() - quietSince >= quietMs) return Math.round(quietSince - t0);
        } else quietSince = null;
        await sleep(25);
    }
    return null;
}

/** The Pixel-7-like profile of `runtime-web.mjs`: 150 ms RTT, 1.6 Mbps down, 750 kbps up, 4× CPU. */
async function throttle(page, { network = true, cpu = 4 } = {}) {
    const cdp = await page.context().newCDPSession(page);
    if (network)
        await cdp.send("Network.emulateNetworkConditions", {
            offline: false,
            latency: 150,
            downloadThroughput: (1.6 * 1024 * 1024) / 8,
            uploadThroughput: (750 * 1024) / 8,
        });
    if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    return cdp;
}

/**
 * Event Timing entries of real interactions (`interactionId` set), buffered in `window.__ev`. This
 * is what INP is computed from: duration = input delay + event handlers + time until the next
 * frame is presented. Entries below 16 ms (the API's floor) are not reported, so a probe with none
 * reads as "16 or less".
 */
const EVENT_TIMING_INIT = `(() => {
  window.__ev = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.interactionId) continue;
        window.__ev.push({ name: e.name, id: e.interactionId, start: e.startTime, duration: e.duration,
          delay: e.processingStart - e.startTime, processing: e.processingEnd - e.processingStart });
      }
    }).observe({ type: "event", durationThreshold: 16, buffered: true });
  } catch {}
})();`;

/** Rows of a list that carry data (not the skeleton). */
const firstRowProbe = () => {
    const rows = [...document.querySelectorAll("main tbody tr")].filter(
        (tr) => !tr.querySelector('[data-slot="skeleton"]') && (tr.innerText ?? "").trim().length > 0,
    );
    return rows.length > 0 ? performance.now() : false;
};

/**
 * Clicks through `routes.nav` in a loop (sidebar links), `rounds` times: the first round is a first
 * visit, the next ones revisits. Per step: time until the URL changes, until the page settles, and
 * the RSC / BFF requests it issued.
 */
async function navLoop(page, tracker, roundNames = ["first", "revisit"]) {
    await page.goto(`${baseUrl(app)}${routes.nav[0]}`, { waitUntil: "commit", timeout: 120_000 });
    await settle(page, tracker, performance.now());
    const navRows = [];
    for (const round of roundNames) {
        for (let i = 1; i <= routes.nav.length; i += 1) {
            const target = routes.nav[i % routes.nav.length];
            const mark = tracker.log.length;
            const t0 = performance.now();
            const link = page.locator(`a[href="${target}"]`).filter({ visible: true }).first();
            let via = "link";
            if (await link.count()) await link.click({ timeout: 5_000 });
            else {
                via = "router.push";
                await page.evaluate((href) => window.next?.router?.push(href), target);
            }
            await page.waitForURL((u) => u.pathname === target, { timeout: 30_000 }).catch(() => undefined);
            const urlMs = Math.round(performance.now() - t0);
            const settledMs = await settle(page, tracker, t0);
            const reqs = tracker.log.slice(mark);
            navRows.push({
                round,
                to: target,
                via,
                urlMs,
                settledMs,
                rsc: reqs.filter((r) => r.rsc && !r.prefetch).length,
                prefetch: reqs.filter((r) => r.prefetch).length,
                bff: reqs.filter((r) => r.bff).length,
                ...(settledMs === null ? { busy: lastBusy } : {}),
            });
            console.log(
                `nav[${round}] → ${target}: url ${urlMs} ms, settled ${settledMs} ms (${via}, rsc ${navRows.at(-1).rsc}, bff ${navRows.at(-1).bff})`,
            );
        }
    }
    return {
        rows: navRows,
        first: stats(navRows.filter((r) => r.round === "first").map((r) => r.settledMs)),
        revisit: stats(navRows.filter((r) => r.round === "revisit").map((r) => r.settledMs)),
    };
}

/** Hard load of each list page, `n` times, on a fresh page: TTFB, FCP, first data row, settled, BFF calls. */
async function listLoads(context, listRoutes, n, profile = null) {
    const lists = [];
    for (const route of listRoutes) {
        const samplesRows = [];
        for (let i = 0; i < n; i += 1) {
            const p = await context.newPage();
            if (profile === "throttled") await throttle(p);
            const tr = track(p);
            const t0 = performance.now();
            await p.goto(`${baseUrl(app)}${route}`, { waitUntil: "commit", timeout: 120_000 });
            const firstRow = await p
                .waitForFunction(firstRowProbe, null, { timeout: 60_000, polling: "raf" })
                .then((h) => h.jsonValue())
                .catch(() => null);
            const nav = await p.evaluate(() => {
                const n = performance.getEntriesByType("navigation")[0];
                const fcp = performance.getEntriesByName("first-contentful-paint")[0];
                return {
                    ttfb: n ? n.responseStart - n.requestStart : null,
                    fcp: fcp?.startTime ?? null,
                    domContentLoaded: n?.domContentLoadedEventEnd ?? null,
                };
            });
            const settledMs = await settle(p, tr, t0);
            samplesRows.push({
                ttfbMs: nav.ttfb,
                fcpMs: nav.fcp,
                dclMs: nav.domContentLoaded,
                firstRowMs: firstRow,
                settledMs,
                bffCalls: tr.log.filter((r) => r.bff).length,
                prefetches: tr.log.filter((r) => r.prefetch).length,
                prefetchKb: Math.round(tr.prefetchBytes.total / 102.4) / 10,
            });
            await p.close();
        }
        const row = {
            route,
            ttfbMs: median(samplesRows.map((s) => s.ttfbMs)),
            fcpMs: median(samplesRows.map((s) => s.fcpMs)),
            firstRowMs: median(samplesRows.map((s) => s.firstRowMs)),
            settledMs: median(samplesRows.map((s) => s.settledMs)),
            bffCalls: median(samplesRows.map((s) => s.bffCalls)),
            samples: samplesRows,
        };
        lists.push(row);
        console.log(
            `list${profile ? ` (${profile})` : ""} ${route}: ttfb ${row.ttfbMs}, fcp ${row.fcpMs}, first row ${row.firstRowMs}, settled ${row.settledMs} ms, ${row.bffCalls} BFF calls`,
        );
    }
    return lists;
}

/** Pages whose heaviest part loads lazily, and the selector that is there once it is drawn. */
const HEAVY = {
    admin: [
        { name: "revenue chart", route: shopPath("admin", "/analytics/revenue"), selector: "main .recharts-surface" },
        { name: "audience charts", route: shopPath("admin", "/analytics/audience"), selector: "main .recharts-surface" },
        {
            name: "product editor",
            route: shopPath("admin", `/products/${state.fixtures.productId}`),
            selector: "main .ProseMirror",
        },
    ],
    platform: [
        { name: "infrastructure chart", route: "/infrastructure", selector: "main .recharts-surface" },
        { name: "shop revenue chart", route: `/tenants/${state.fixtures.tenantId}`, selector: "main .recharts-surface" },
    ],
};

/** Hard load of each {@link HEAVY} page, `n` times on a fresh page: FCP and the time its heavy part is drawn. */
async function heavyLoads(context, n, profile = null) {
    const rows = [];
    for (const target of HEAVY[app]) {
        const samplesRows = [];
        for (let i = 0; i < n; i += 1) {
            const p = await context.newPage();
            if (profile === "throttled") await throttle(p);
            await p.goto(`${baseUrl(app)}${target.route}`, { waitUntil: "commit", timeout: 120_000 });
            const drawnMs = await p
                .waitForFunction((sel) => (document.querySelector(sel) ? performance.now() : false), target.selector, {
                    timeout: profile ? 60_000 : 20_000,
                    polling: "raf",
                })
                .then((h) => h.jsonValue())
                .catch(() => null);
            const fcpMs = await p.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null);
            samplesRows.push({ fcpMs, drawnMs });
            await p.close();
        }
        const row = {
            name: target.name,
            route: target.route,
            fcpMs: median(samplesRows.map((s) => s.fcpMs)),
            drawnMs: median(samplesRows.map((s) => s.drawnMs)),
            samples: samplesRows,
        };
        rows.push(row);
        console.log(
            `heavy${profile ? ` (${profile})` : ""} ${target.name} (${target.route}): fcp ${row.fcpMs}, drawn ${row.drawnMs} ms`,
        );
    }
    return rows;
}

/**
 * The interactions an owner repeats all day, per app. Each probe gets a fresh page on `route`,
 * `ready` waits until the page can take the input, `act` performs it and `done` resolves once the UI
 * shows the result (a page-side predicate).
 */
const PROBES = {
    admin: [
        {
            name: "select-all (products)",
            route: shopPath("admin", "/products"),
            ready: firstRowProbe,
            act: (p) => p.locator('main thead [role="checkbox"]').first().click(),
            done: () =>
                document.querySelectorAll(
                    'main tbody [role="checkbox"][aria-checked="true"], main tbody [role="checkbox"][data-checked]',
                ).length > 1,
        },
        {
            name: "tab switch (orders)",
            route: shopPath("admin", "/orders"),
            ready: firstRowProbe,
            act: (p) => p.locator('main [role="tab"][aria-selected="false"]').first().click(),
            done: () => {
                const tabs = [...document.querySelectorAll('main [role="tab"]')];
                return tabs.length > 1 && tabs[0].getAttribute("aria-selected") === "false";
            },
        },
        {
            name: "type 6 chars (product search)",
            route: shopPath("admin", "/products"),
            ready: firstRowProbe,
            act: async (p) => {
                const box = p.locator('main input[type="search"], main input[placeholder]').first();
                await box.click();
                await box.pressSequentially("گوشیسا", { delay: 60 });
            },
            done: () => {
                const box = document.querySelector('main input[type="search"], main input[placeholder]');
                return box?.value?.length === 6;
            },
        },
        {
            name: "open quick edit (products)",
            route: shopPath("admin", "/products"),
            ready: firstRowProbe,
            act: async (p) => {
                const row = p.locator("main tbody tr").first();
                await row.hover();
                await row.getByRole("button", { name: "ویرایش سریع" }).first().click();
            },
            done: () => document.querySelector("main tbody form") !== null,
        },
    ],
    platform: [
        {
            name: "type 6 chars (tenants search)",
            route: "/tenants",
            ready: firstRowProbe,
            act: async (p) => {
                const box = p.locator('main input[type="search"], main input[placeholder]').first();
                await box.click();
                await box.pressSequentially("electr", { delay: 60 });
            },
            done: () => document.querySelector('main input[type="search"], main input[placeholder]')?.value?.length === 6,
        },
        {
            name: "tab switch (billing)",
            route: "/billing",
            ready: () => document.querySelectorAll('main [role="tab"]').length > 1,
            act: (p) => p.locator('main [role="tab"][aria-selected="false"]').first().click(),
            done: () => document.querySelector('main [role="tab"]')?.getAttribute("aria-selected") === "false",
        },
    ],
};

/**
 * Runs each probe `runs` times per CPU profile. Per run: `worstMs`, the longest Event Timing
 * duration among the interaction's events (≥ 16 ms, else 16), and `doneMs`, the wall time from the
 * input until `done` holds. Medians across runs.
 */
async function interactions(context) {
    const rows = [];
    for (const cpu of [1, 4]) {
        for (const probe of PROBES[app] ?? []) {
            const samplesRows = [];
            for (let i = 0; i < runs; i += 1) {
                const p = await context.newPage();
                await p.addInitScript(EVENT_TIMING_INIT);
                const tr = track(p);
                await p.goto(`${baseUrl(app)}${probe.route}`, { waitUntil: "commit", timeout: 120_000 });
                const ok = await p
                    .waitForFunction(probe.ready, null, { timeout: 60_000, polling: "raf" })
                    .then(() => true)
                    .catch(() => false);
                await settle(p, tr, performance.now());
                if (cpu > 1) await throttle(p, { network: false, cpu });
                await sleep(300);
                const mark = await p.evaluate(() => {
                    window.__ev.length = 0;
                    return performance.now();
                });
                const t0 = performance.now();
                let error = null;
                try {
                    if (!ok) throw new Error("not ready");
                    await probe.act(p);
                    await p.waitForFunction(probe.done, null, { timeout: 30_000, polling: "raf" });
                } catch (e) {
                    error = e.message.split("\n")[0];
                }
                const doneMs = error ? null : Math.round(performance.now() - t0);
                await sleep(500);
                const ev = await p.evaluate((m) => window.__ev.filter((e) => e.start >= m - 5), mark);
                const byId = new Map();
                for (const e of ev) byId.set(e.id, Math.max(byId.get(e.id) ?? 0, e.duration));
                const durations = [...byId.values()];
                samplesRows.push({
                    worstMs: error ? null : Math.max(16, ...durations),
                    interactions: durations.length,
                    doneMs,
                    ...(error ? { error } : {}),
                });
                await p.close();
            }
            const row = {
                probe: probe.name,
                cpu,
                worstMs: median(samplesRows.map((s) => s.worstMs)),
                doneMs: median(samplesRows.map((s) => s.doneMs)),
                samples: samplesRows,
            };
            rows.push(row);
            console.log(`interaction ${probe.name} @${cpu}x CPU: worst event ${row.worstMs} ms, done ${row.doneMs} ms`);
        }
    }
    return rows;
}

/** A fresh signed-in browser: hard load of `nav[0]`, then 9 sidebar clicks; sums script bytes on the wire. */
async function sessionJs(b) {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
    const p = await ctx.newPage();
    await signIn(p, app);
    const tr = track(p);
    const scripts = [];
    p.on("requestfinished", async (r) => {
        if (r.resourceType() !== "script") return;
        const sizes = await r.sizes().catch(() => null);
        scripts.push({ url: r.url(), bytes: sizes ? sizes.responseBodySize : 0 });
    });
    const steps = [];
    await p.goto(`${baseUrl(app)}${routes.nav[0]}`, { waitUntil: "commit", timeout: 120_000 });
    await settle(p, tr, performance.now());
    steps.push({ to: routes.nav[0], scripts: scripts.length });
    for (let i = 1; i < 10; i += 1) {
        const target = routes.nav[i % routes.nav.length];
        const t0 = performance.now();
        const link = p.locator(`a[href="${target}"]`).filter({ visible: true }).first();
        if (await link.count()) await link.click({ timeout: 5_000 });
        else await p.evaluate((href) => window.next?.router?.push(href), target);
        await p.waitForURL((u) => u.pathname === target, { timeout: 30_000 }).catch(() => undefined);
        await settle(p, tr, t0);
        steps.push({ to: target, scripts: scripts.length });
    }
    await sleep(500);
    await ctx.close();
    const kbOf = (list) => Math.round(list.reduce((s, x) => s + x.bytes, 0) / 102.4) / 10;
    const out = { navigations: 10, scriptFiles: scripts.length, scriptWireKb: kbOf(scripts), steps };
    console.log(`session: ${out.scriptFiles} scripts, ${out.scriptWireKb} KB on the wire over 10 navigations`);
    return out;
}

async function hardLoad(page, tracker, route) {
    const t0 = performance.now();
    const res = await page
        .goto(`${baseUrl(app)}${route}`, { waitUntil: "commit", timeout: 120_000 })
        .catch((e) => ({ status: () => `error ${e.message.split("\n")[0]}` }));
    const settledMs = await settle(page, tracker, t0);
    return { route, status: res?.status?.() ?? null, settledMs };
}

const accessLines = () => (existsSync(accessLog) ? readFileSync(accessLog, "utf8").split("\n").filter(Boolean) : []);

try {
    const ready = await server.ready;
    report.readyMs = ready.ms;
    report.rssAfterReadyMb = server.rss().totalMb;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
    const page = await context.newPage();
    report.signInMs = await signIn(page, app);
    const tracker = track(page);

    /** Every run starts from empty API caches (`--warm-api` keeps them), so the crawl's API and DB cost is comparable. */
    if (!args["warm-api"]) stack("api-cold");

    /** Phase 1: crawl. */
    let crawlLog = [];
    if (phases.has("crawl")) {
        stack("pgss-reset");
        const logStart = accessLines().length;
        const crawlRows = [];
        for (const route of routes.crawl) crawlRows.push(await hardLoad(page, tracker, route));
        report.crawl = { visits: crawlRows.length, settled: stats(crawlRows.map((r) => r.settledMs)), rows: crawlRows };
        console.log(`crawl: settled p50 ${report.crawl.settled.p50} ms, p95 ${report.crawl.settled.p95} ms`);
        const crawlAll = accessLines()
            .slice(logStart)
            .map((l) => JSON.parse(l));
        crawlLog = crawlAll.filter((l) => l.method === "GET" && l.url.startsWith(apiPrefix) && l.status < 400);
        /** Every API request the crawl caused (BFF calls, server renders, prefetch renders), and the router's prefetches. */
        report.crawl.apiRequests = crawlAll.length;
        report.crawl.prefetches = tracker.log.filter((r) => r.prefetch).length;
        report.crawl.prefetchKb = Math.round(tracker.prefetchBytes.total / 102.4) / 10;
        report.rssAfterCrawlMb = server.rss().totalMb;
    }

    /** Phase 2: client navigation loop, two rounds. */
    if (phases.has("nav")) report.navigation = await navLoop(page, tracker);

    /** Phase 3: time to data on list pages (fresh page per run, same signed-in context). */
    if (phases.has("lists")) report.lists = await listLoads(context, routes.lists, runs);
    if (phases.has("crawl")) stack("pgss-top", "--label", `${app}-crawl`);

    /**
     * Phase 4: payloads. HTML: a plain document GET with the session cookie (raw and gzip size,
     * time). RSC: the flight response a client navigation to the route downloads, captured in the
     * browser (fresh page on a neutral route, then `router.push`), so the router's own headers and
     * cache-busting parameter are exactly right. Prefetch responses are not counted.
     */
    const cookie = await cookieHeader(context, baseUrl(app));
    const neutral = app === "admin" ? "/account" : "/settings";
    if (phases.has("payloads")) report.payloads = [];
    for (const route of phases.has("payloads") ? routes.rsc : []) {
        const t0 = performance.now();
        const res = await fetch(`${baseUrl(app)}${route}`, {
            headers: { cookie, "accept-encoding": "identity" },
            redirect: "manual",
        });
        const buf = Buffer.from(await res.arrayBuffer());
        const html = {
            status: res.status,
            totalMs: Math.round(performance.now() - t0),
            rawKb: Math.round(buf.length / 102.4) / 10,
            gzipKb: Math.round(gzipSize(buf) / 102.4) / 10,
        };
        const p = await context.newPage();
        const tr = track(p);
        await p.goto(`${baseUrl(app)}${neutral}`, { waitUntil: "commit" });
        await settle(p, tr, performance.now());
        const flight = p
            .waitForResponse(
                (r) => {
                    const u = new URL(r.url());
                    return (
                        r.request().headers().rsc === "1" &&
                        !r.request().headers()["next-router-prefetch"] &&
                        decodeURI(u.pathname) === decodeURI(route.split("?")[0])
                    );
                },
                { timeout: 30_000 },
            )
            .catch(() => null);
        const n0 = performance.now();
        await p.evaluate((href) => window.next?.router?.push(href), route);
        const response = await flight;
        let rsc = null;
        if (response) {
            const body = await response.body().catch(() => Buffer.alloc(0));
            const sizes = await response
                .request()
                .sizes()
                .catch(() => null);
            rsc = {
                status: response.status(),
                ms: Math.round(performance.now() - n0),
                rawKb: Math.round(body.length / 102.4) / 10,
                gzipKb: Math.round(gzipSize(body) / 102.4) / 10,
                wireKb: sizes ? Math.round(sizes.responseBodySize / 102.4) / 10 : null,
            };
        }
        await p.close();
        report.payloads.push({ route, html, rsc });
        console.log(
            `payload ${route}: html ${html.rawKb} KB (${html.gzipKb} gz) ${html.totalMs} ms, rsc ${rsc?.rawKb ?? "?"} KB (${rsc?.gzipKb ?? "?"} gz) ${rsc?.ms ?? "?"} ms`,
        );
    }

    /** Phase 5: API latency, direct vs BFF, for the 15 most-called endpoints of the crawl (needs phase 1). */
    const byRoute = new Map();
    for (const l of crawlLog) {
        const e = byRoute.get(l.route) ?? { route: l.route, calls: 0, urls: new Map(), apiMs: [] };
        e.calls += 1;
        e.apiMs.push(l.ms);
        e.urls.set(l.url, (e.urls.get(l.url) ?? 0) + 1);
        byRoute.set(l.route, e);
    }
    const top = [...byRoute.values()].sort((a, b) => b.calls - a.calls).slice(0, 15);
    /** `__Host-` prefixed in a production build (`next start`), plain in dev. */
    const sessionCookie = (await context.cookies(baseUrl(app))).find((c) => c.name.replace(/^__Host-/, "") === `${app}_session`);
    const token = sessionCookie ? JSON.parse(decodeURIComponent(sessionCookie.value)).token : null;
    const directHeaders = {
        authorization: `Bearer ${token}`,
        "accept-language": "fa",
        ...(app === "admin" ? { "x-raayti-tenant": SHOP } : {}),
    };
    const time = async (url, headers) => {
        const t0 = performance.now();
        const res = await fetch(url, { headers });
        await res.arrayBuffer();
        const timing = /app;dur=([\d.]+)/.exec(res.headers.get("server-timing") ?? "")?.[1];
        return { ms: performance.now() - t0, status: res.status, appMs: timing ? Number(timing) : null };
    };
    if (phases.has("api")) report.apiLatency = [];
    for (const e of phases.has("api") ? top : []) {
        const url = [...e.urls.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const directUrl = `http://127.0.0.1:${PORTS.api}${url}`;
        const bffUrl = `${baseUrl(app)}${bffPrefix}${url.slice(apiPrefix.length)}`;
        for (let i = 0; i < 3; i += 1) {
            await time(directUrl, directHeaders);
            await time(bffUrl, { cookie });
        }
        const direct = [];
        const bff = [];
        for (let i = 0; i < samples; i += 1) {
            direct.push(await time(directUrl, directHeaders));
            bff.push(await time(bffUrl, { cookie }));
        }
        const d = stats(direct.map((r) => r.ms));
        const b = stats(bff.map((r) => r.ms));
        const row = {
            route: e.route,
            url,
            crawlCalls: e.calls,
            crawlApiMsP50: median(e.apiMs),
            status: { direct: direct[0].status, bff: bff[0].status },
            direct: d,
            directAppMs: stats(direct.map((r) => r.appMs)),
            bff: b,
            bffOverheadP50Ms: d.p50 !== null && b.p50 !== null ? Math.round((b.p50 - d.p50) * 10) / 10 : null,
        };
        report.apiLatency.push(row);
        console.log(`api ${e.route} (${e.calls}×): direct p50 ${d.p50} p95 ${d.p95} | bff p50 ${b.p50} p95 ${b.p95} ms`);
    }
    /** Phase 6: interaction latency (Event Timing), desktop and 4× CPU. */
    if (phases.has("interactions")) report.interactions = await interactions(context);

    /** Phase 7: the throttled (Pixel-7-like) profile: list hard loads and one navigation round. */
    if (phases.has("throttled")) {
        const tp = await context.newPage();
        const ttr = track(tp);
        await throttle(tp);
        report.throttled = {
            lists: await listLoads(context, routes.lists.slice(0, 3), runs, "throttled"),
            navigation: await navLoop(tp, ttr, ["first", "revisit"]),
        };
        await tp.close();
    }

    /** Phase 8: script bytes a fresh browser downloads over a 10-navigation session. */
    if (phases.has("session")) report.session = await sessionJs(browser);

    /** Phase 9: pages with a lazily loaded heavy part, until that part is drawn. */
    if (phases.has("heavy")) report.heavy = await heavyLoads(context, Math.max(runs, 3));
    if (phases.has("heavy-throttled")) report.heavyThrottled = await heavyLoads(context, runs, "throttled");

    report.rssAtEndMb = server.rss().totalMb;
    report.logBytes = statSync(logFile).size;
    await context.close();
} finally {
    await browser.close();
    await server.stop();
    writeJson(path.join(out, `${outName}.json`), report);
}
