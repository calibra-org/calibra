#!/usr/bin/env node
/**
 * Runs the whole harness one step at a time (never two servers or a build next to a server):
 *
 *   node scripts/perf/run-all.mjs --out <dir> [--apps admin,platform,web] [--steps build,runtime,dev] [--build-runs 3] [--fresh-db]
 *
 * Per app: `build.mjs` (cold production build, median of `--build-runs`, + bundle stats) → `runtime-*.mjs` (`next start` + browser) →
 * `dev-loop.mjs` (`next dev`; it removes only `.next/dev`, so the production build survives).
 * `--apps marketing` runs the build step only: the runtime and dev-loop probes drive a signed-in panel
 * or a shop against the API, which the static landing has neither of. Its page is measured by
 * `marketing-html.mjs`, `budgets.mjs` and `apps/marketing/tests` instead.
 * The perf stack (database copy, env files, API) is brought up first if `<out>/stack.json` has no
 * database yet (or with `--fresh-db`), and the API is (re)started from a fresh `node ace build`.
 * The stack is left running for follow-up runs; `node scripts/perf/stack.mjs down --out <dir>` drops it.
 * Ends with `summarize.mjs`, which writes `<out>/summary.md`.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

import { acquirePerfLock, outDir, parseArgs, readJson } from "./lib.mjs";

const args = parseArgs();
const out = outDir(args);
const apps = String(args.apps ?? "admin,platform,web").split(",");
const steps = new Set(String(args.steps ?? "build,runtime,dev").split(","));
const run = (script, ...argv) => {
    console.log(`\n▶ ${script} ${argv.join(" ")}`);
    execFileSync("node", [path.join(import.meta.dirname, script), ...argv, "--out", out], { stdio: "inherit" });
};

/** One lock for the whole run; every step inherits it (`PERF_LOCK_OWNER`). */
await acquirePerfLock("run-all");
if (args["fresh-db"] || !readJson(path.join(out, "stack.json"))?.db) run("stack.mjs", "up");
run("stack.mjs", "api-up", "--build");
for (const app of apps) {
    if (steps.has("build")) run("build.mjs", "--app", app, "--runs", String(args["build-runs"] ?? 3));
    if (app === "marketing") continue;
    if (steps.has("runtime"))
        run(app === "web" ? "runtime-web.mjs" : "runtime-panel.mjs", ...(app === "web" ? [] : ["--app", app]));
    if (steps.has("dev")) run("dev-loop.mjs", "--app", app);
}
run("summarize.mjs", ...(args.compare ? ["--compare", args.compare] : []));
