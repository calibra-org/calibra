#!/usr/bin/env node
/**
 * Is a `next dev` restart warm? Starts `next dev` with an empty `.next/dev`, signs in (panels), loads
 * the app's routes once (compiling them), waits `--idle` seconds, stops the server the way spin and the
 * harness do (SIGTERM to the whole process group, SIGKILL after `--grace` seconds), then starts it
 * again with the disk cache kept and loads the same routes. Reports how long the stop took, whether it
 * needed SIGKILL, what Turbopack's persistent cache holds after it (bytes, committed sequence number),
 * and the compile time of every route before and after the restart.
 *
 *   node scripts/perf/restart-probe.mjs --app admin|web|platform --out <dir> [--label x] [--idle 5] [--grace 10] [--routes 3]
 *
 * Extra env for the dev server goes in `PERF_DEV_ENV` (`KEY=value,KEY=value`). Writes
 * `<out>/restart-<app>-<label>.json`.
 */
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import {
    APP_DIR,
    PORTS,
    acquirePerfLock,
    baseUrl,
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
    writeJson,
} from "./lib.mjs";
import { routesFor } from "./routes.mjs";

const args = parseArgs();
const app = args.app;
const out = outDir(args);
const label = String(args.label ?? "default");
const idleS = Number(args.idle ?? 5);
const graceS = Number(args.grace ?? 10);
const routes = routesFor(app, readState(args).fixtures).dev.slice(0, Number(args.routes ?? 3));
const dir = APP_DIR(app);
const cacheDir = path.join(dir, ".next/dev/cache/turbopack");
const logFile = path.join(out, `restart-${app}-${label}.log`);
rmSync(logFile, { force: true });
const extraEnv = Object.fromEntries(
    String(process.env.PERF_DEV_ENV ?? "")
        .split(",")
        .filter(Boolean)
        .map((kv) => kv.split("=")),
);

function cacheState() {
    let bytes = 0;
    let files = 0;
    let seq = null;
    try {
        for (const version of readdirSync(cacheDir)) {
            const vdir = path.join(cacheDir, version);
            for (const f of readdirSync(vdir)) {
                files += 1;
                bytes += statSync(path.join(vdir, f)).size;
                if (f === "CURRENT") seq = JSON.parse(readFileSync(path.join(vdir, f), "utf8")).max_sequence_number;
            }
        }
    } catch {
        /** No cache yet. */
    }
    return { files, mb: Math.round(bytes / 1048576), seq };
}

function start() {
    return startServer({
        name: `next dev ${app}`,
        cmd: nextBin(app),
        args: ["dev", "-p", String(PORTS[app])],
        cwd: dir,
        env: { ...nextEnv(), ...extraEnv },
        readyPattern: /Ready in/,
        logFile,
        timeoutMs: 600_000,
    });
}

/** SIGTERM to the group, then SIGKILL after the grace period, timing the exit. */
async function stop(server) {
    const t0 = performance.now();
    process.kill(-server.pgid, "SIGTERM");
    const exited = await Promise.race([server.exited.then(() => true), sleep(graceS * 1000).then(() => false)]);
    let killed = false;
    if (!exited) {
        killed = true;
        try {
            process.kill(-server.pgid, "SIGKILL");
        } catch {
            /** Gone. */
        }
        await server.exited;
    }
    /** Wait until every member of the group is gone (the forked server may outlive the launcher). */
    for (let i = 0; i < 600; i += 1) {
        if (server.rss().members.length === 0) break;
        await sleep(100);
    }
    return { ms: Math.round(performance.now() - t0), killed };
}

async function loadAll(context, server) {
    const rows = [];
    for (const route of routes) {
        const page = await context.newPage();
        const since = performance.now();
        const t0 = performance.now();
        await page.goto(`${baseUrl(app)}${route}`, { waitUntil: "load", timeout: 600_000 }).catch(() => null);
        const wallMs = Math.round(performance.now() - t0);
        await page.close();
        const line = server.lines.find((e) => e.t >= since && e.line.includes(` ${route.split("?")[0]} `) && / in /.test(e.line));
        const next = /next\.js: ([\d.]+)(m?s)/.exec(line?.line ?? "");
        rows.push({ route, wallMs, nextMs: next ? Number(next[1]) * (next[2] === "s" ? 1000 : 1) : null });
    }
    return rows;
}

await acquirePerfLock(`restart-probe ${app}`);
const report = { app, label, idleS, graceS, extraEnv, machine: machine() };
rmSync(path.join(dir, ".next/dev"), { recursive: true, force: true });
const { chromium } = await playwright();
const browser = await chromium.launch();
let server = start();
try {
    await server.ready;
    let ctx = await browser.newContext({ locale: "fa-IR" });
    if (app !== "web") await signIn(await ctx.newPage(), app);
    report.cold = await loadAll(ctx, server);
    await ctx.close();
    report.cacheBeforeIdle = cacheState();
    await sleep(idleS * 1000);
    report.cacheBeforeStop = cacheState();
    report.stop = await stop(server);
    report.cacheAfterStop = cacheState();
    server = start();
    await server.ready;
    ctx = await browser.newContext({ locale: "fa-IR" });
    if (app !== "web") await signIn(await ctx.newPage(), app);
    report.restart = await loadAll(ctx, server);
    await ctx.close();
    report.stop2 = await stop(server);
    server = null;
} finally {
    if (server) await server.stop();
    await browser.close();
    writeJson(path.join(out, `restart-${app}-${label}.json`), report);
}
const sum = (rows) => rows.reduce((s, r) => s + (r.nextMs ?? 0), 0);
console.log(
    `${app} ${label}: stop ${report.stop.ms} ms${report.stop.killed ? " (SIGKILL)" : ""}, cache ${JSON.stringify(report.cacheAfterStop)}, compile cold ${sum(report.cold)} ms → after restart ${sum(report.restart)} ms`,
);
