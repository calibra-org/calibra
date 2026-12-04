#!/usr/bin/env node
/**
 * Production build of one Next app: wall time, peak RSS of the build's process group, and the
 * client JavaScript it ships. Run it with no dev or production server of the same machine budget
 * running (builds are the heaviest step).
 *
 *   node scripts/perf/build.mjs --app admin|web|platform|marketing --out <dir> [--runs 3] [--keep-cache] [--stats-only]
 *
 * Bundle numbers come from Next's own `.next/diagnostics/route-bundle-stats.json` (Next 16 writes
 * the first-load chunk list of every route there): per route the first-load JS is the union of
 * those chunks, measured raw, gzip and brotli. "Shared" is the set of chunks every app route loads.
 * `total client JS` is every `.js` under `.next/static/chunks` (lazy chunks included).
 *
 * Writes `<out>/build-<app>.json`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

import {
    APP_DIR,
    acquirePerfLock,
    dirStats,
    groupRss,
    machine,
    median,
    nextBin,
    nextEnv,
    outDir,
    parseArgs,
    startServer,
    writeJson,
} from "./lib.mjs";

const args = parseArgs();
const app = args.app;
if (!["admin", "web", "platform", "marketing"].includes(app)) {
    console.error("--app admin|web|platform|marketing is required");
    process.exit(2);
}
const out = outDir(args);
const dir = APP_DIR(app);
const report = { app, machine: machine() };

/** One `next build`: wall time, peak RSS of its process group, and the phase times Next prints. */
async function buildOnce(logFile) {
    if (!args["keep-cache"]) rmSync(path.join(dir, ".next"), { recursive: true, force: true });
    rmSync(logFile, { force: true });
    const t0 = performance.now();
    const proc = startServer({
        name: `build ${app}`,
        cmd: nextBin(app),
        args: ["build"],
        cwd: dir,
        env: nextEnv({ NODE_ENV: "production" }),
        readyPattern: /(?!)/,
        logFile,
        timeoutMs: 3_600_000,
    });
    proc.ready.catch(() => undefined);
    let peak = 0;
    const sampler = setInterval(() => {
        peak = Math.max(peak, groupRss(proc.pgid).totalMb);
    }, 500);
    const { code } = await proc.exited;
    clearInterval(sampler);
    const text = readFileSync(logFile, "utf8");
    const secs = (re) => {
        const v = re.exec(text)?.[1];
        if (!v) return null;
        return v.endsWith("ms") ? Number.parseFloat(v) / 1000 : Number.parseFloat(v);
    };
    return {
        buildMs: Math.round(performance.now() - t0),
        exitCode: code,
        peakRssMb: peak,
        compileS: secs(/Compiled successfully in ([\d.]+\s*m?s)/),
        typecheckS: secs(/Finished TypeScript in ([\d.]+\s*m?s)/),
        staticGenS: secs(/Generating static pages[^\n]*in ([\d.]+\s*m?s)/),
    };
}

if (!args["stats-only"]) {
    await acquirePerfLock(`build ${app}`);
    /** `--runs N` repeats the cold build and reports medians: build times swing with machine load. */
    const runs = Number(args.runs ?? 1);
    const samples = [];
    for (let i = 0; i < runs; i += 1) {
        const logFile = path.join(out, `build-${app}.log`);
        const sample = await buildOnce(logFile);
        samples.push(sample);
        console.log(
            `${app} build ${i + 1}/${runs}: ${sample.buildMs} ms (compile ${sample.compileS} s, typecheck ${sample.typecheckS} s)`,
        );
        if (sample.exitCode !== 0) {
            writeJson(path.join(out, `build-${app}.json`), { ...report, samples });
            console.error(`build failed, see ${logFile}`);
            process.exit(1);
        }
    }
    const med = (k) => median(samples.map((x) => x[k]));
    Object.assign(report, {
        runs,
        buildMs: med("buildMs"),
        peakRssMb: Math.max(...samples.map((x) => x.peakRssMb)),
        compiledIn: `${med("compileS")}s`,
        typecheckIn: `${med("typecheckS")}s`,
        staticGenIn: `${med("staticGenS")}s`,
        samples,
    });
}

const sizeCache = new Map();
function sizes(rel) {
    if (sizeCache.has(rel)) return sizeCache.get(rel);
    const file = path.join(dir, rel);
    const buf = readFileSync(file);
    const s = {
        raw: buf.length,
        gzip: gzipSync(buf, { level: 9 }).length,
        brotli: brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
    };
    sizeCache.set(rel, s);
    return s;
}
const sum = (files) =>
    files.reduce(
        (acc, f) => {
            const s = sizes(f);
            return { raw: acc.raw + s.raw, gzip: acc.gzip + s.gzip, brotli: acc.brotli + s.brotli };
        },
        { raw: 0, gzip: 0, brotli: 0 },
    );
const kb = (n) => Math.round(n / 102.4) / 10;

const statsFile = path.join(dir, ".next/diagnostics/route-bundle-stats.json");
if (!existsSync(statsFile)) throw new Error(`${statsFile} missing — did the build finish?`);
const routes = JSON.parse(readFileSync(statsFile, "utf8")).filter((r) => !/^\/_(not-found|global-error)/.test(r.route));
const appRoutes = routes.filter((r) => r.firstLoadChunkPaths?.length);
const shared =
    appRoutes.reduce(
        (acc, r) => (acc === null ? new Set(r.firstLoadChunkPaths) : new Set(r.firstLoadChunkPaths.filter((c) => acc.has(c)))),
        null,
    ) ?? new Set();
const sharedSize = sum([...shared]);
report.sharedJs = {
    chunks: shared.size,
    rawKb: kb(sharedSize.raw),
    gzipKb: kb(sharedSize.gzip),
    brotliKb: kb(sharedSize.brotli),
};
report.routes = appRoutes
    .map((r) => {
        const total = sum(r.firstLoadChunkPaths);
        const own = sum(r.firstLoadChunkPaths.filter((c) => !shared.has(c)));
        return {
            route: r.route,
            chunks: r.firstLoadChunkPaths.length,
            firstLoadRawKb: kb(total.raw),
            firstLoadGzipKb: kb(total.gzip),
            firstLoadBrotliKb: kb(total.brotli),
            routeOnlyGzipKb: kb(own.gzip),
        };
    })
    .sort((a, b) => b.firstLoadGzipKb - a.firstLoadGzipKb);
const gz = report.routes.map((r) => r.firstLoadGzipKb).sort((a, b) => a - b);
report.firstLoadGzipKb = { min: gz[0], median: gz[Math.floor(gz.length / 2)], max: gz.at(-1), routes: gz.length };
const chunkDir = path.join(dir, ".next/static/chunks");
const allJs = dirStats(chunkDir, ".js");
let allGzip = 0;
for (const f of execFileSync("find", [chunkDir, "-name", "*.js", "-type", "f"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean)) {
    allGzip += gzipSync(readFileSync(f), { level: 9 }).length;
}
report.totalClientJs = { files: allJs.files, rawKb: kb(allJs.bytes), gzipKb: kb(allGzip) };
report.totalCss = dirStats(path.join(dir, ".next/static"), ".css");
report.serverBundle = dirStats(path.join(dir, ".next/server"), ".js");
writeJson(path.join(out, `build-${app}.json`), report);
console.log(
    `${app}: build ${report.buildMs ?? "-"} ms, peak RSS ${report.peakRssMb ?? "-"} MB, shared ${report.sharedJs.gzipKb} KB gz, first-load median ${report.firstLoadGzipKb.median} KB gz (max ${report.firstLoadGzipKb.max}), total client JS ${report.totalClientJs.gzipKb} KB gz in ${allJs.files} files`,
);
