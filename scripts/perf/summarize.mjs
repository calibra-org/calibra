#!/usr/bin/env node
/**
 * Turns the JSON results in `<out>` into one markdown summary (`<out>/summary.md`), and, with
 * `--compare <before-dir>`, a before → after column for every number both runs have.
 *
 *   node scripts/perf/summarize.mjs --out <dir> [--compare <before-dir>] [--title "Baseline"]
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

import { outDir, parseArgs, readJson } from "./lib.mjs";

const args = parseArgs();
const out = outDir(args);
const before = args.compare ? path.resolve(args.compare) : null;
const load = (dir, name) => (dir ? readJson(path.join(dir, name)) : null);
const lines = [];
const push = (...l) => lines.push(...l);

/** `a → b` when a before value exists, else just `b`. */
function cell(after, prev, unit = "") {
    const f = (v) => (v === null || v === undefined ? "–" : `${typeof v === "number" ? Math.round(v * 10) / 10 : v}${unit}`);
    if (prev === undefined || prev === null || !before) return f(after);
    return `${f(prev)} → ${f(after)}`;
}
const table = (head, rows) => {
    push(`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`);
    for (const r of rows) push(`| ${r.join(" | ")} |`);
    push("");
};
const dec = (r) => {
    try {
        return decodeURI(r);
    } catch {
        return r;
    }
};
const short = (r) => {
    const d = dec(r);
    return d.length > 38 ? `${d.slice(0, 36)}…` : d;
};

const stack = load(out, "stack.json");
push(`# ${args.title ?? "Performance baseline"}`, "");
const anyMachine = ["build-admin.json", "dev-admin.json", "runtime-web.json"].map((f) => load(out, f)?.machine).find(Boolean);
if (anyMachine)
    push(
        `Commit \`${anyMachine.gitHead}\`, Node ${anyMachine.node}, ${anyMachine.cpus} CPUs, measured ${anyMachine.at.slice(0, 10)}. Shop \`${process.env.PERF_SHOP ?? "electro"}\`; database copy \`${stack?.db?.database ?? "?"}\` (${stack?.db?.size ?? "?"}) of \`${stack?.db?.source ?? "?"}\`.`,
        "",
    );

/** 1. Dev loop. */
const devApps = ["admin", "web", "platform"].filter((a) => load(out, `dev-${a}.json`));
if (devApps.length) {
    push("## 1. Dev loop (`next dev`, Turbopack)", "");
    const rows = devApps.map((a) => {
        const d = load(out, `dev-${a}.json`);
        const b = load(before, `dev-${a}.json`);
        return [
            a,
            cell(d.cold?.readyMs, b?.cold?.readyMs, " ms"),
            cell(d.cold?.hmr?.editToDomMs, b?.cold?.hmr?.editToDomMs, " ms"),
            cell(d.cold?.hmr?.revertToDomMs, b?.cold?.hmr?.revertToDomMs, " ms"),
            cell(d.cold?.crawl?.over2s, b?.cold?.crawl?.over2s),
            cell(d.cold?.rssAfterCrawlMb, b?.cold?.rssAfterCrawlMb, " MB"),
            cell(d.cold?.peakRssMb, b?.cold?.peakRssMb, " MB"),
            cell(d.cold?.chunks?.client?.files, b?.cold?.chunks?.client?.files),
            cell(d.cold?.chunks?.server?.files, b?.cold?.chunks?.server?.files),
            cell(d.restart?.readyMs, b?.restart?.readyMs, " ms"),
        ];
    });
    table(
        [
            "app",
            "cold ready",
            "HMR edit→DOM",
            "HMR revert→DOM",
            "crawl pages >2 s (of 30)",
            "RSS after crawl",
            "peak RSS",
            "client chunks",
            "server chunks",
            "restart ready (disk cache)",
        ],
        rows,
    );
    for (const a of devApps) {
        const d = load(out, `dev-${a}.json`);
        const b = load(before, `dev-${a}.json`);
        push(
            `**${a}**: per route, cold = first load (compiles), warm = second load, restart = first load after a restart with the disk cache. Wall time to \`load\`; "next.js" and "generate-params" are the dev server's own split of the request (\`next.js\` holds the on-demand compile).`,
            "",
        );
        table(
            ["route", "cold", "cold next.js", "warm", "warm TTFB", "warm next.js / generate-params / app", "restart"],
            (d.cold?.routes ?? []).map((r, i) => {
                const br = b?.cold?.routes?.[i];
                const rr = d.restart?.routes?.[i];
                const brr = b?.restart?.routes?.[i];
                return [
                    `\`${short(r.route)}\``,
                    cell(r.cold.wallMs, br?.cold?.wallMs, " ms"),
                    cell(r.cold.server?.nextMs, br?.cold?.server?.nextMs, " ms"),
                    cell(r.warm.wallMs, br?.warm?.wallMs, " ms"),
                    cell(r.warm.ttfbMs, br?.warm?.ttfbMs, " ms"),
                    `${r.warm.server?.nextMs ?? "–"} / ${r.warm.server?.generateParamsMs ?? "–"} / ${r.warm.server?.appMs ?? "–"} ms`,
                    cell(rr?.cold?.wallMs, brr?.cold?.wallMs, " ms"),
                ];
            }),
        );
        const q = d.requests;
        if (q) {
            push(
                `Whole session (${q.pages.n} page requests, ${q.api.n} BFF / route-handler requests; the transmit SSE stream excluded): pages p50 ${q.pages.totalMs.p50} ms / p95 ${q.pages.totalMs.p95} ms (next.js p50 ${q.pages.nextMs.p50} ms, generate-params p50 ${q.pages.generateParamsMs.p50 ?? "–"} ms, app p50 ${q.pages.appMs.p50} ms), ${q.pages.over2s} over 2 s; route handlers p50 ${q.api.totalMs.p50} ms / p95 ${q.api.totalMs.p95} ms (next.js p50 ${q.api.nextMs.p50} ms), ${q.api.over2s} over 2 s. Sign-in (first compile of the login page, its action and the landing page): ${d.cold.signInMs ?? "–"} ms. RSS: ${d.cold.rssAfterReadyMb} MB ready → ${d.cold.rssAfterRoutesMb} MB after 6 routes → ${d.cold.rssAfterCrawlMb} MB after the crawl.`,
                "",
            );
        }
    }
}

/** 2. Production builds. */
const buildApps = ["admin", "web", "platform"].filter((a) => load(out, `build-${a}.json`));
if (buildApps.length) {
    push("## 2. Production build (`next build`, Turbopack)", "");
    table(
        [
            "app",
            "build wall",
            "compile",
            "typecheck",
            "peak RSS",
            "shared JS (gz)",
            "first-load JS gz: median / max",
            "total client JS (gz, files)",
            "CSS",
        ],
        buildApps.map((a) => {
            const d = load(out, `build-${a}.json`);
            const b = load(before, `build-${a}.json`);
            return [
                a,
                cell(d.buildMs && d.buildMs / 1000, b?.buildMs && b.buildMs / 1000, " s"),
                d.compiledIn ?? "–",
                d.typecheckIn ?? "–",
                cell(d.peakRssMb, b?.peakRssMb, " MB"),
                cell(d.sharedJs.gzipKb, b?.sharedJs?.gzipKb, " KB"),
                `${cell(d.firstLoadGzipKb.median, b?.firstLoadGzipKb?.median, " KB")} / ${cell(d.firstLoadGzipKb.max, b?.firstLoadGzipKb?.max, " KB")}`,
                `${cell(d.totalClientJs.gzipKb, b?.totalClientJs?.gzipKb, " KB")} (${d.totalClientJs.files})`,
                `${Math.round(d.totalCss.bytes / 1024)} KB`,
            ];
        }),
    );
    for (const a of buildApps) {
        const d = load(out, `build-${a}.json`);
        const b = load(before, `build-${a}.json`);
        push(`**${a}**, heaviest 8 routes by first-load JS (gzip; "route-only" excludes the shared chunks):`, "");
        table(
            ["route", "first load (gz)", "route-only (gz)", "chunks"],
            d.routes.slice(0, 8).map((r) => {
                const br = b?.routes?.find((x) => x.route === r.route);
                return [
                    `\`${short(r.route)}\``,
                    cell(r.firstLoadGzipKb, br?.firstLoadGzipKb, " KB"),
                    cell(r.routeOnlyGzipKb, br?.routeOnlyGzipKb, " KB"),
                    r.chunks,
                ];
            }),
        );
    }
}

/** 3a. Storefront runtime. */
const web = load(out, "runtime-web.json");
const webB = load(before, "runtime-web.json");
if (web) {
    push("## 3. Runtime: storefront (`next start`)", "");
    push("Server-cold = first request per route after start (empty caches); vitals are medians of fresh browser contexts.", "");
    table(
        ["route", "server-cold TTFB", "HTML raw / gz", "RSC raw / gz"],
        web.serverCold.map((r, i) => {
            const p = web.payloads?.find((x) => x.route === r.route);
            return [
                `\`${short(r.route)}\``,
                cell(r.ttfbMs, webB?.serverCold?.[i]?.ttfbMs, " ms"),
                `${r.rawKb} / ${r.gzipKb} KB`,
                p?.rsc ? `${p.rsc.rawKb} / ${p.rsc.gzipKb} KB` : "–",
            ];
        }),
    );
    /**
     * Hydration INP: B0's method (`report.hydration`, a tap stream from FCP) replaced the single tap
     * at FCP (`hydrationInp`). The two are not comparable, so a before taken with the old method
     * shows no arrow.
     */
    const hydrationInp = (report, route) => report?.hydration?.find((h) => h.route === route)?.inp;
    for (const profile of ["desktop", "mobile"]) {
        const rows = web.vitals?.[profile] ?? [];
        if (!rows.length) continue;
        push(
            profile === "mobile"
                ? "**Mobile** (Pixel 7, 150 ms RTT, 1.6 Mbps, 4× CPU). Times in ms, medians; INP~ is one synthetic tap after load, hydration INP~ the worst of a tap stream from FCP in a fresh context (B0):"
                : "**Desktop** (1440×900, unthrottled). Times in ms, medians; INP~ is one synthetic tap after load:",
            "",
        );
        table(
            [
                "route",
                "TTFB",
                "FCP",
                "LCP cold",
                "LCP warm",
                "CLS",
                "INP~",
                ...(profile === "mobile" ? ["hydration INP~"] : []),
                "HTML (wire)",
                "JS (wire)",
                "total (wire)",
                "LCP element",
            ],
            rows.map((r, i) => {
                const b = webB?.vitals?.[profile]?.[i];
                return [
                    `\`${short(r.route)}\``,
                    cell(r.cold.ttfb, b?.cold?.ttfb, ""),
                    cell(r.cold.fcp, b?.cold?.fcp, ""),
                    cell(r.cold.lcp, b?.cold?.lcp, ""),
                    cell(r.warm.lcp, b?.warm?.lcp, ""),
                    cell(r.cold.cls, b?.cold?.cls, ""),
                    cell(r.cold.inp, b?.cold?.inp, ""),
                    ...(profile === "mobile" ? [cell(hydrationInp(web, r.route), hydrationInp(webB, r.route), "")] : []),
                    cell(r.cold.htmlWireKb, b?.cold?.htmlWireKb, " KB"),
                    cell(r.cold.jsKb, b?.cold?.jsKb, " KB"),
                    cell(r.cold.totalKb, b?.cold?.totalKb, " KB"),
                    r.cold.lcpEl ?? "–",
                ];
            }),
        );
    }
    if (web.crawl) {
        push(
            `Crawl of ${web.crawl.visits} pages: load p50 ${web.crawl.load.p50} ms / p95 ${web.crawl.load.p95} ms; ${web.crawl.apiCalls} API calls (${web.crawl.apiCallsPerVisit} per visit, ${web.crawl.apiCacheHits} API cache hits), API time p50 ${web.crawl.apiMs.p50} ms / p95 ${web.crawl.apiMs.p95} ms. Server RSS after crawl ${web.rssAfterCrawlMb} MB.`,
            "",
        );
    }
}

/** 3b. Panels runtime. */
for (const app of ["admin", "platform"]) {
    const d = load(out, `runtime-${app}.json`);
    const b = load(before, `runtime-${app}.json`);
    if (!d) continue;
    push(`## 3. Runtime: ${app === "admin" ? "shop admin" : "platform console"} (\`next start\`)`, "");
    push(
        `Sign-in ${d.signInMs} ms. Hard-load crawl of ${d.crawl.visits} pages, time to settled: p50 ${cell(d.crawl.settled.p50, b?.crawl?.settled?.p50, " ms")}, p95 ${cell(d.crawl.settled.p95, b?.crawl?.settled?.p95, " ms")}. Server RSS after crawl ${d.rssAfterCrawlMb} MB.`,
        "",
    );
    push("**Client navigation** (sidebar click → URL changes → page settled; first visit / revisit):", "");
    const first = d.navigation.rows.filter((r) => r.round === "first");
    const rev = d.navigation.rows.filter((r) => r.round === "revisit");
    table(
        ["to", "URL (first)", "settled (first)", "settled (revisit)", "RSC req (first)", "BFF calls (first)", "via"],
        first.map((r, i) => {
            const bf = b?.navigation?.rows?.filter((x) => x.round === "first")?.[i];
            const br = b?.navigation?.rows?.filter((x) => x.round === "revisit")?.[i];
            return [
                `\`${short(r.to)}\``,
                cell(r.urlMs, bf?.urlMs, " ms"),
                cell(r.settledMs, bf?.settledMs, " ms"),
                cell(rev[i]?.settledMs, br?.settledMs, " ms"),
                r.rsc,
                r.bff,
                r.via,
            ];
        }),
    );
    push("**Time to data** (hard load → first data row in the table; medians):", "");
    table(
        ["list", "TTFB", "FCP", "first row", "settled", "BFF calls"],
        d.lists.map((r, i) => {
            const bl = b?.lists?.[i];
            return [
                `\`${short(r.route)}\``,
                cell(r.ttfbMs, bl?.ttfbMs, " ms"),
                cell(r.fcpMs, bl?.fcpMs, " ms"),
                cell(r.firstRowMs, bl?.firstRowMs, " ms"),
                cell(r.settledMs, bl?.settledMs, " ms"),
                r.bffCalls,
            ];
        }),
    );
    push("**Payloads** (HTML document; RSC flight of a client navigation):", "");
    table(
        ["route", "HTML raw / gz", "HTML time", "RSC raw / gz", "RSC time"],
        d.payloads.map((p) => [
            `\`${short(p.route)}\``,
            `${p.html.rawKb} / ${p.html.gzipKb} KB`,
            `${p.html.totalMs} ms`,
            p.rsc ? `${p.rsc.rawKb} / ${p.rsc.gzipKb} KB` : "–",
            p.rsc ? `${p.rsc.ms} ms` : "–",
        ]),
    );
    push(
        `**API latency**, top ${d.apiLatency.length} GET endpoints by calls during the crawl (${d.apiLatency[0]?.direct?.n ?? "?"} sequential samples each; ms):`,
        "",
    );
    table(
        ["endpoint", "calls in crawl", "direct p50", "direct p95", "API self p50", "BFF p50", "BFF p95", "BFF overhead p50"],
        d.apiLatency.map((r) => {
            const br = b?.apiLatency?.find((x) => x.route === r.route);
            return [
                `\`${r.route.replace(/^\/api\/v1\//, "")}\``,
                r.crawlCalls,
                cell(r.direct.p50, br?.direct?.p50),
                cell(r.direct.p95, br?.direct?.p95),
                cell(r.directAppMs?.p50, br?.directAppMs?.p50),
                cell(r.bff.p50, br?.bff?.p50),
                cell(r.bff.p95, br?.bff?.p95),
                cell(r.bffOverheadP50Ms, br?.bffOverheadP50Ms),
            ];
        }),
    );
}

/** 4. Database. */
const pg = ["admin-crawl", "platform-crawl", "web-crawl"].map((l) => [l, load(out, `pgss-${l}.json`)]).filter(([, j]) => j);
if (pg.length) {
    push("## 4. Database: top statements during the crawls", "");
    push(
        "From the copy's statement log (`log_min_duration_statement = 0`, copy only): execution time per normalized statement. `parse/bind` is extended-protocol overhead.",
        "",
    );
    for (const [label, j] of pg) {
        const jb = load(before, `pgss-${label}.json`);
        push(
            `**${label}**: ${cell(j.calls, jb?.calls)} statements executed, ${cell(j.totalMs, jb?.totalMs, " ms")} execution, ${j.parseBindMs} ms parse/bind, ${j.statements} distinct.`,
            "",
        );
        table(
            ["calls", "total ms", "mean ms", "max ms", "statement"],
            j.topByTotalTime
                .slice(0, 12)
                .map((r) => [
                    r.calls,
                    r.totalMs,
                    r.meanMs,
                    r.maxMs,
                    `\`${r.query.slice(0, 140).replace(/\|/g, "\\|").replace(/`/g, "'")}\``,
                ]),
        );
    }
}

const file = path.join(out, "summary.md");
writeFileSync(file, `${lines.join("\n")}\n`);
console.log(`wrote ${file}`);
