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
 *
 * "Settled" counts the panel's own skeletons (`[data-slot=skeleton]`, `[aria-busy=true]`) inside
 * `<main>` that are on screen (a lazy widget parked below the fold does not count) and BFF calls (`/api/admin/*`, `/api/platform/*`); the transmit SSE stream is ignored.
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
    baseUrl,
    cookieHeader,
    gzipSize,
    machine,
    median,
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
if (!["admin", "platform"].includes(app)) {
    console.error("--app admin|platform is required");
    process.exit(2);
}
const out = outDir(args);
const state = readState(args);
const routes = routesFor(app, state.fixtures);
const runs = Number(args.runs ?? 3);
const samples = Number(args.samples ?? 30);
const dir = APP_DIR(app);
const bffPrefix = app === "admin" ? "/api/admin/" : "/api/platform/";
const apiPrefix = app === "admin" ? "/api/v1/admin/" : "/api/v1/platform/";
const accessLog = state.env.accessLog;
const stack = (...argv) =>
    execFileSync("node", [path.join(import.meta.dirname, "stack.mjs"), ...argv, "--out", out], { stdio: "inherit" });

if (!existsSync(path.join(dir, ".next/BUILD_ID")))
    throw new Error(`no production build in ${dir}/.next — run build.mjs --app ${app}`);
const logFile = path.join(out, `runtime-${app}.log`);
rmSync(logFile, { force: true });
const report = { app, host: HOSTS[app], machine: machine() };

const server = startServer({
    name: `next start ${app}`,
    cmd: nextBin(app),
    args: ["start", "-p", String(PORTS[app])],
    cwd: dir,
    env: nextEnv({ NODE_ENV: "production" }),
    readyPattern: /Ready in/,
    logFile,
});
const { chromium } = await playwright();
const browser = await chromium.launch();

/** In-flight BFF requests per page (with their start time), for the settle check. */
function track(page) {
    const inflight = new Map();
    const log = [];
    const isBff = (url) => new URL(url).pathname.startsWith(bffPrefix) && !url.includes("__transmit");
    page.on("request", (r) => {
        const t = performance.now();
        log.push({ t, url: r.url(), rsc: r.headers().rsc === "1" || /[?&]_rsc=/.test(r.url()), bff: isBff(r.url()) });
        if (isBff(r.url())) inflight.set(r, t);
    });
    const done = (r) => inflight.delete(r);
    page.on("requestfinished", done);
    page.on("requestfailed", done);
    return { inflight, log };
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
    stack("pgss-reset");
    const logStart = accessLines().length;
    const crawlRows = [];
    for (const route of routes.crawl) crawlRows.push(await hardLoad(page, tracker, route));
    report.crawl = { visits: crawlRows.length, settled: stats(crawlRows.map((r) => r.settledMs)), rows: crawlRows };
    console.log(`crawl: settled p50 ${report.crawl.settled.p50} ms, p95 ${report.crawl.settled.p95} ms`);
    const crawlLog = accessLines()
        .slice(logStart)
        .map((l) => JSON.parse(l))
        .filter((l) => l.method === "GET" && l.url.startsWith(apiPrefix) && l.status < 400);
    report.rssAfterCrawlMb = server.rss().totalMb;

    /** Phase 2: client navigation loop, two rounds. */
    await page.goto(`${baseUrl(app)}${routes.nav[0]}`, { waitUntil: "commit" });
    await settle(page, tracker, performance.now());
    const navRows = [];
    for (const round of ["first", "revisit"]) {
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
                rsc: reqs.filter((r) => r.rsc).length,
                bff: reqs.filter((r) => r.bff).length,
                ...(settledMs === null ? { busy: lastBusy } : {}),
            });
            console.log(
                `nav[${round}] → ${target}: url ${urlMs} ms, settled ${settledMs} ms (${via}, rsc ${navRows.at(-1).rsc}, bff ${navRows.at(-1).bff})`,
            );
        }
    }
    report.navigation = {
        rows: navRows,
        first: stats(navRows.filter((r) => r.round === "first").map((r) => r.settledMs)),
        revisit: stats(navRows.filter((r) => r.round === "revisit").map((r) => r.settledMs)),
    };

    /** Phase 3: time to data on list pages (fresh page per run, same signed-in context). */
    const lists = [];
    for (const route of routes.lists) {
        const samplesRows = [];
        for (let i = 0; i < runs; i += 1) {
            const p = await context.newPage();
            const tr = track(p);
            const t0 = performance.now();
            await p.goto(`${baseUrl(app)}${route}`, { waitUntil: "commit", timeout: 120_000 });
            const firstRow = await p
                .waitForFunction(
                    () => {
                        const rows = [...document.querySelectorAll("main tbody tr")].filter(
                            (tr) => !tr.querySelector('[data-slot="skeleton"]') && (tr.innerText ?? "").trim().length > 0,
                        );
                        return rows.length > 0 ? performance.now() : false;
                    },
                    null,
                    { timeout: 60_000, polling: "raf" },
                )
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
            `list ${route}: ttfb ${row.ttfbMs}, fcp ${row.fcpMs}, first row ${row.firstRowMs}, settled ${row.settledMs} ms, ${row.bffCalls} BFF calls`,
        );
    }
    report.lists = lists;
    stack("pgss-top", "--label", `${app}-crawl`);

    /**
     * Phase 4: payloads. HTML: a plain document GET with the session cookie (raw and gzip size,
     * time). RSC: the flight response a client navigation to the route downloads, captured in the
     * browser (fresh page on a neutral route, then `router.push`), so the router's own headers and
     * cache-busting parameter are exactly right. Prefetch responses are not counted.
     */
    const cookie = await cookieHeader(context, baseUrl(app));
    report.payloads = [];
    const neutral = app === "admin" ? "/profile" : "/settings";
    for (const route of routes.rsc) {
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

    /** Phase 5: API latency, direct vs BFF, for the 15 most-called endpoints of the crawl. */
    const byRoute = new Map();
    for (const l of crawlLog) {
        const e = byRoute.get(l.route) ?? { route: l.route, calls: 0, urls: new Map(), apiMs: [] };
        e.calls += 1;
        e.apiMs.push(l.ms);
        e.urls.set(l.url, (e.urls.get(l.url) ?? 0) + 1);
        byRoute.set(l.route, e);
    }
    const top = [...byRoute.values()].sort((a, b) => b.calls - a.calls).slice(0, 15);
    const sessionCookie = (await context.cookies(baseUrl(app))).find((c) => c.name === `${app}_session`);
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
    report.apiLatency = [];
    for (const e of top) {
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
    report.rssAtEndMb = server.rss().totalMb;
    report.logBytes = statSync(logFile).size;
    await context.close();
} finally {
    await browser.close();
    await server.stop();
    writeJson(path.join(out, `runtime-${app}.json`), report);
}
