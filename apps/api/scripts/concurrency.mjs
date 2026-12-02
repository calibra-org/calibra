#!/usr/bin/env node
/**
 * Fires authenticated admin GETs at a running API, either all at once (concurrency levels) or one by
 * one (per-endpoint latency), and prints a JSON report. Built only on Node built-ins, so it runs
 * against any API: the perf stack's (`scripts/perf/stack.mjs api-up`), a spin's, or staging.
 *
 *   node apps/api/scripts/concurrency.mjs --base http://127.0.0.1:14501 --levels 10,20,40,80
 *   node apps/api/scripts/concurrency.mjs --base … --sequential 30 --out /tmp/x.json
 *
 * Signs in once with `POST /api/v1/auth/login` (`--email`, `--password`, `--tenant`), then for each
 * level sends `level` requests at the same moment, cycling through `--paths`. A request that has no
 * answer after `--timeout` ms counts as a timeout: a pool deadlock shows up as a wall of timeouts,
 * because Knex waits up to 60 s for a connection before it fails. After a level with timeouts the
 * script waits `--recover` ms so the stuck requests drain before the next level.
 *
 * Exit code: 0 when every request of every level answered 2xx, 1 otherwise.
 */
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
    options: {
        base: { type: "string", default: process.env.API_BASE ?? "http://127.0.0.1:3333" },
        tenant: { type: "string", default: process.env.PERF_SHOP ?? "electro" },
        email: { type: "string" },
        password: { type: "string", default: process.env.PERF_PASSWORD ?? "Passw0rd1!" },
        levels: { type: "string", default: "10,20,40,80" },
        rounds: { type: "string", default: "3" },
        sequential: { type: "string" },
        timeout: { type: "string", default: "15000" },
        recover: { type: "string", default: "65000" },
        paths: { type: "string" },
        out: { type: "string" },
    },
});

/** The chrome and list reads a hard load of an admin list makes (the baseline crawl's most-called GETs). */
const DEFAULT_PATHS = [
    "/api/v1/admin/settings/datetime",
    "/api/v1/admin/shop",
    "/api/v1/admin/profile",
    "/api/v1/admin/notifications",
    "/api/v1/admin/settings/general",
    "/api/v1/admin/orders/counts",
    "/api/v1/admin/returns/counts",
    "/api/v1/admin/reviews?limit=20",
    "/api/v1/admin/orders?limit=20",
    "/api/v1/admin/customers?limit=20",
    "/api/v1/admin/products?limit=20",
    "/api/v1/admin/categories",
];

const base = args.base.replace(/\/$/, "");
const paths = args.paths ? args.paths.split(",") : DEFAULT_PATHS;
const timeoutMs = Number(args.timeout);
const email = args.email ?? `admin@${args.tenant}.raayti.dev`;

function quantile(sorted, q) {
    if (sorted.length === 0) return null;
    const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
    return Math.round(sorted[i] * 10) / 10;
}

function stats(ms) {
    const sorted = [...ms].sort((a, b) => a - b);
    return { n: sorted.length, p50: quantile(sorted, 0.5), p95: quantile(sorted, 0.95), max: quantile(sorted, 1) };
}

/** Signs in, waiting out the sign-in limiter (429 + `retryAfter`) when back-to-back runs trip it. */
async function login() {
    for (let attempt = 0; ; attempt += 1) {
        const res = await fetch(`${base}/api/v1/auth/login`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-raayti-tenant": args.tenant },
            body: JSON.stringify({ email, password: args.password }),
        });
        if (res.status === 429 && attempt < 5) {
            const wait = Number((await res.json().catch(() => ({})))?.errors?.[0]?.retryAfter ?? 30);
            console.error(`sign-in limited; retrying in ${wait} s`);
            await new Promise((resolve) => setTimeout(resolve, (wait + 1) * 1000));
            continue;
        }
        if (!res.ok) throw new Error(`login failed: ${res.status} ${await res.text()}`);
        const body = await res.json();
        return body.token.value;
    }
}

async function timed(path, headers) {
    const t0 = performance.now();
    try {
        const res = await fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(timeoutMs) });
        const bytes = (await res.arrayBuffer()).byteLength;
        return { path, status: res.status, ms: performance.now() - t0, bytes };
    } catch (error) {
        const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
        return {
            path,
            status: timedOut ? "timeout" : "error",
            ms: performance.now() - t0,
            bytes: 0,
            error: String(error?.message ?? error),
        };
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const token = await login();
const headers = { authorization: `Bearer ${token}`, "x-raayti-tenant": args.tenant, "accept-language": "fa" };
const report = { base, tenant: args.tenant, at: new Date().toISOString(), timeoutMs, paths };
let failed = false;

for (const path of paths) {
    const warm = await timed(path, headers);
    if (warm.status !== 200) console.error(`warm-up ${path}: ${warm.status}`);
}

if (args.sequential) {
    const samples = Number(args.sequential);
    report.sequential = [];
    for (const path of paths) {
        const runs = [];
        for (let i = 0; i < samples; i += 1) runs.push(await timed(path, headers));
        const row = { path, status: runs[0].status, bytes: runs[0].bytes, ...stats(runs.map((r) => r.ms)) };
        report.sequential.push(row);
        console.log(`${path}: p50 ${row.p50} p95 ${row.p95} ms, ${row.bytes} B`);
        if (runs.some((r) => r.status !== 200)) failed = true;
    }
} else {
    report.levels = [];
    for (const level of args.levels.split(",").map(Number)) {
        for (let round = 0; round < Number(args.rounds); round += 1) {
            const t0 = performance.now();
            const results = await Promise.all(Array.from({ length: level }, (_, i) => timed(paths[i % paths.length], headers)));
            const wallMs = Math.round(performance.now() - t0);
            const byStatus = {};
            for (const r of results) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
            const ok = results.filter((r) => typeof r.status === "number" && r.status >= 200 && r.status < 300);
            const row = { level, round, wallMs, ok: ok.length, byStatus, latency: stats(ok.map((r) => r.ms)) };
            report.levels.push(row);
            console.log(
                `level ${level} round ${round}: ${ok.length}/${level} ok in ${wallMs} ms, p50 ${row.latency.p50} p95 ${row.latency.p95} ms ${JSON.stringify(byStatus)}`,
            );
            if (ok.length !== level) {
                failed = true;
                if (results.some((r) => r.status === "timeout")) await sleep(Number(args.recover));
            }
        }
    }
}

if (args.out) writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`);
process.exit(failed ? 1 : 0);
