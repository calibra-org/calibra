#!/usr/bin/env node
/**
 * How Turbopack's disk cache grows across dev sessions while the code changes under it (branch
 * switches, rebases, edits): `--cycles` times, start `next dev` with the cache kept, sign in (panels),
 * load the app's first `--routes` dev routes, then stop (persisting the cache, as spin does) and change
 * the shared component the HMR step edits (`routes.mjs`), as a branch switch would. Reports the cache
 * size and file count after every cycle. The edited file is restored at the end, also on Ctrl-C.
 *
 *   node scripts/perf/cache-churn.mjs --app admin|web|platform --out <dir> [--label x] [--cycles 6] [--routes 3]
 *
 * Starts from an empty `.next/dev`. Writes `<out>/churn-<app>-<label>.json`.
 */
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
    startServer,
    writeJson,
} from "./lib.mjs";
import { routesFor } from "./routes.mjs";

const args = parseArgs();
const app = args.app;
const out = outDir(args);
const label = String(args.label ?? "default");
const cycles = Number(args.cycles ?? 6);
const plan = routesFor(app, readState(args).fixtures);
const routes = plan.dev.slice(0, Number(args.routes ?? 3));
const dir = APP_DIR(app);
const editFile = path.join(dir, plan.hmr.file);
const original = readFileSync(editFile, "utf8");
const restore = () => {
    if (readFileSync(editFile, "utf8") !== original) writeFileSync(editFile, original);
};
process.on("SIGINT", () => {
    restore();
    process.exit(130);
});
const logFile = path.join(out, `churn-${app}-${label}.log`);
rmSync(logFile, { force: true });

function cacheState() {
    const root = path.join(dir, ".next/dev/cache/turbopack");
    let bytes = 0;
    let files = 0;
    const walk = (d) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) walk(p);
            else {
                files += 1;
                bytes += statSync(p).size;
            }
        }
    };
    try {
        walk(root);
    } catch {
        /** Not there yet. */
    }
    return { files, mb: Math.round(bytes / 1048576) };
}

await acquirePerfLock(`cache-churn ${app}`);
const report = { app, label, cycles: [], machine: machine() };
rmSync(path.join(dir, ".next/dev"), { recursive: true, force: true });
const { chromium } = await playwright();
const browser = await chromium.launch();
try {
    for (let i = 0; i < cycles; i += 1) {
        const server = startServer({
            name: `next dev ${app}`,
            cmd: nextBin(app),
            args: ["dev", "-p", String(PORTS[app])],
            cwd: dir,
            env: { ...nextEnv(), __NEXT_DEV_WAIT_FOR_TURBOPACK_SHUTDOWN: "1" },
            readyPattern: /Ready in/,
            logFile,
            timeoutMs: 600_000,
        });
        try {
            await server.ready;
            const ctx = await browser.newContext({ locale: "fa-IR" });
            if (app !== "web") await signIn(await ctx.newPage(), app);
            const t0 = performance.now();
            for (const route of routes) {
                const page = await ctx.newPage();
                await page.goto(`${baseUrl(app)}${route}`, { waitUntil: "load", timeout: 600_000 }).catch(() => null);
                await page.close();
            }
            const loadMs = Math.round(performance.now() - t0);
            await ctx.close();
            const rssMb = server.rss().totalMb;
            await server.stop();
            const cache = cacheState();
            report.cycles.push({ cycle: i + 1, loadMs, rssMb, ...cache });
            console.log(
                `${app} ${label} cycle ${i + 1}: load ${loadMs} ms, rss ${rssMb} MB, cache ${cache.mb} MB in ${cache.files} files`,
            );
        } finally {
            await server.stop();
        }
        /** A branch switch's worth of change: the shared component exports something new. */
        writeFileSync(editFile, `${original}\nexport const perfChurn${i} = "${Date.now().toString(36)}";\n`);
    }
} finally {
    restore();
    await browser.close();
    writeJson(path.join(out, `churn-${app}-${label}.json`), report);
}
