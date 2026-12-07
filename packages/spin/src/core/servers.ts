import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { log } from "../log";

import { nextDevAllowedOrigins } from "./env-render";
import { isPidAlive, readPid, startHostProcess, stopHostProcess, waitForPortsFree } from "./host-process";
import type { SpinMeta } from "./meta";
import { AGENT_SERVER_ENTRY, apiNdjsonLogFile } from "./paths";
import { effectivePort, requirePort } from "./ports";
import { isPortListening } from "./probes";

/**
 * Host-process orchestration for the apps. Raayti runs api/queue/admin/web/platform/agent on the
 * host (HMR) — only datastores + observability are containers. The agent (web panel) is spawned
 * last, pointing at the built panel server in the running spin package.
 */

/** Every host service this spin can run, in teardown order. */
export const HOST_SERVICE_IDS = ["api", "admin", "queue", "web", "agent", "platform", "marketing", "mcp"] as const;

/**
 * Every queue the API dispatches onto. `default` carries the control-plane schedules (billing
 * renew/dunning, usage rollup, domains recheck, health compute) and `mail.sendLater`; `imports` /
 * `exports` carry the product + order I/O runners. A queue missing here is never consumed.
 */
export const QUEUE_WORKER_QUEUES = ["default", "imports", "exports", "messages"] as const;

/** Argv for the spin's queue worker — `node ace queue:work` over {@link QUEUE_WORKER_QUEUES}. */
export function queueWorkerArgs(): string[] {
    return ["--filter", "@raayti/api", "exec", "node", "ace", "queue:work", `--queue=${QUEUE_WORKER_QUEUES.join(",")}`];
}

/** The V8 heap limit (MB) each `next dev` runs with unless `SPIN_NEXT_DEV_HEAP_MB` says otherwise. */
export const NEXT_DEV_HEAP_MB = 4096;

/**
 * `NODE_OPTIONS` for a `next dev` server: the caller's own options plus a heap cap. Without one,
 * `next dev` gives its server half the machine's RAM as heap (24 GB on a 48 GB box, `cli/next-dev.js`),
 * so a long session can grow far past what the machine can spare before V8 collects in earnest. With
 * a cap, Next's own safety net (`devMemoryThresholdRestart`, a restart at 80% of the heap) and the
 * spin memory guard both fire at a sane size. An explicit `--max-old-space-size` in the caller's
 * `NODE_OPTIONS` wins; `SPIN_NEXT_DEV_HEAP_MB` changes the default.
 */
export function nextDevNodeOptions(env: NodeJS.ProcessEnv = process.env): string {
    const inherited = (env.NODE_OPTIONS ?? "").trim();
    if (/--max[-_]old[-_]space[-_]size/.test(inherited)) return inherited;
    const raw = Number(env.SPIN_NEXT_DEV_HEAP_MB);
    const heapMb = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : NEXT_DEV_HEAP_MB;
    return [inherited, `--max-old-space-size=${heapMb}`].filter(Boolean).join(" ");
}

/**
 * Env for every `next dev` spin starts: the heap cap, and a full Turbopack shutdown on exit.
 *
 * `next dev` normally exits fast: its launcher SIGKILLs the server 100 ms after SIGTERM
 * (`NEXT_EXIT_TIMEOUT_MS` in `cli/next-dev.js`), and the server only runs Turbopack's exit handlers
 * instead of persisting its task graph (`projectOnExit`, not `projectShutdown`). A restart then keeps
 * only the last periodic snapshot of the disk cache, and a kill that lands while a snapshot or a
 * compaction is being written leaves the cache empty: the admin and the console restarted fully cold
 * after a session. `__NEXT_DEV_WAIT_FOR_TURBOPACK_SHUTDOWN=1` (Next's own switch, read by
 * `cli/next-dev.js` and `hot-reloader-turbopack.js`) makes the launcher wait for its server and the
 * server persist the cache before it exits, so every spin stop, panel restart and memory-guard restart
 * comes back warm. The stop takes about a second longer; `stopGraceMs` allows 30 s.
 */
export function nextDevEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
    return { NODE_OPTIONS: nextDevNodeOptions(env), __NEXT_DEV_WAIT_FOR_TURBOPACK_SHUTDOWN: "1" };
}

async function spawn(
    meta: SpinMeta,
    service: string,
    cmd: string,
    args: string[],
    cwd: string,
    env: Record<string, string>,
    extraLogs?: string[],
) {
    const result = await startHostProcess({ worktreePath: meta.worktreePath, service, cmd, args, cwd, env, extraLogs });
    log[result.started ? "step" : "skip"](`${service}${result.started ? ` (pid ${result.pid})` : " already running"}`);
}

/**
 * Which optional apps a bring-up starts: `web` unless `--no-web`, `marketing` only with
 * `--with-marketing`, the MCP server only with `--with-mcp`.
 */
export interface HostServerOptions {
    withWeb: boolean;
    withMarketing: boolean;
    withMcp: boolean;
}

/**
 * Start the host processes for a spin. `admin` always starts; `web` starts unless the spin was
 * started with `--no-web`; `marketing` only with `--with-marketing` (its port is ensured by the
 * command before the pipeline renders env and Caddy).
 */
export async function startHostServers(meta: SpinMeta, opts: HostServerOptions): Promise<void> {
    const wt = meta.worktreePath;
    const origins = nextDevAllowedOrigins(meta);

    await spawn(
        meta,
        "api",
        "pnpm",
        ["--filter", "@raayti/api", "dev"],
        wt,
        {
            PORT: String(meta.ports.api),
            HOST: "0.0.0.0",
        },
        /** Matches `SPIN_API_LOG_PATH` in `renderApiEnv` — pino appends there, so spin resets it. */
        [apiNdjsonLogFile(wt)],
    );
    await spawn(meta, "queue", "pnpm", queueWorkerArgs(), wt, {});
    /**
     * Next 16's `next dev` binds `::` when no hostname is given, and Docker Desktop's
     * `host.docker.internal` forwarding on WSL only reaches IPv4 listeners — so Caddy got
     * "connection refused" for every Next app. Pin IPv4 to match the API's `HOST`.
     */
    const NEXT_DEV_HOST = "0.0.0.0";
    await spawn(
        meta,
        "admin",
        "pnpm",
        ["exec", "next", "dev", "-H", NEXT_DEV_HOST, "-p", String(meta.ports.admin)],
        join(wt, "apps/admin"),
        {
            PORT: String(meta.ports.admin),
            NEXT_DEV_ALLOWED_ORIGINS: origins,
            ...nextDevEnv(),
        },
    );
    if (opts.withWeb) {
        await spawn(
            meta,
            "web",
            "pnpm",
            ["exec", "next", "dev", "-H", NEXT_DEV_HOST, "-p", String(meta.ports.web)],
            join(wt, "apps/web"),
            {
                PORT: String(meta.ports.web),
                NEXT_DEV_ALLOWED_ORIGINS: origins,
                ...nextDevEnv(),
            },
        );
    }
    const platformPort = effectivePort(meta, "platform");
    if (platformPort !== null) {
        await spawn(
            meta,
            "platform",
            "pnpm",
            ["exec", "next", "dev", "-H", NEXT_DEV_HOST, "-p", String(platformPort)],
            join(wt, "apps/platform"),
            {
                PORT: String(platformPort),
                NEXT_DEV_ALLOWED_ORIGINS: origins,
                ...nextDevEnv(),
            },
        );
    }
    const marketingPort = opts.withMarketing ? effectivePort(meta, "marketing") : null;
    if (marketingPort !== null) {
        await spawn(
            meta,
            "marketing",
            "pnpm",
            ["exec", "next", "dev", "-H", NEXT_DEV_HOST, "-p", String(marketingPort)],
            join(wt, "apps/marketing"),
            {
                PORT: String(marketingPort),
                NEXT_DEV_ALLOWED_ORIGINS: origins,
                ...nextDevEnv(),
            },
        );
    }
    /**
     * The MCP server: `tsdown --watch` rebuilds it and restarts `node dist/server.js` with
     * `apps/mcp/.env.local` (its `dev` script). Not a `next dev`, so no heap cap or memory guard.
     */
    const mcpPort = opts.withMcp ? effectivePort(meta, "mcp") : null;
    if (mcpPort !== null) {
        await spawn(meta, "mcp", "pnpm", ["--filter", "@raayti/mcp", "dev"], wt, { PORT: String(mcpPort) });
    }
    await spawn(
        meta,
        "agent",
        "node",
        [AGENT_SERVER_ENTRY, "--slug", meta.slug, "--port", String(requirePort(meta, "spinAgent"))],
        wt,
        {},
    );
}

/**
 * Block until the app ports answer. `api` + `admin` are fatal (the primary surfaces — if they
 * don't come up the spin is unusable). `web`, `platform`, `marketing` and `mcp` are **non-fatal**: a single secondary app
 * failing (e.g. a drifted `node_modules` missing its `next` bin — run `pnpm install`) shouldn't
 * discard an otherwise-healthy stack, so it warns loudly and continues. The portless queue worker
 * is checked by pid and also non-fatal.
 */
export async function waitForServersReady(meta: SpinMeta, opts: HostServerOptions): Promise<void> {
    const targets: Array<{ name: string; port: number; fatal: boolean }> = [
        { name: "api", port: meta.ports.api, fatal: true },
        { name: "admin", port: meta.ports.admin, fatal: true },
    ];
    if (opts.withWeb) targets.push({ name: "web", port: meta.ports.web, fatal: false });
    const platformPort = effectivePort(meta, "platform");
    if (platformPort !== null) targets.push({ name: "platform", port: platformPort, fatal: false });
    const marketingPort = opts.withMarketing ? effectivePort(meta, "marketing") : null;
    if (marketingPort !== null) targets.push({ name: "marketing", port: marketingPort, fatal: false });
    const mcpPort = opts.withMcp ? effectivePort(meta, "mcp") : null;
    if (mcpPort !== null) targets.push({ name: "mcp", port: mcpPort, fatal: false });

    for (const target of targets) {
        const deadline = Date.now() + 60_000;
        let ready = false;
        while (Date.now() < deadline) {
            if (await isPortListening(target.port)) {
                ready = true;
                log.success(`${target.name} ready on :${target.port}`);
                break;
            }
            await sleep(500);
        }
        if (ready) continue;
        const hint = `${target.name} did not start within 60s — check .spin/logs/${target.name}.log (if it's a missing binary, run \`pnpm install\`)`;
        if (target.fatal) throw new Error(hint);
        log.warn(hint);
    }

    await sleep(1500);
    const queuePid = await readPid(meta.worktreePath, "queue");
    if (queuePid !== null && isPidAlive(queuePid)) log.success(`queue ready (pid ${queuePid})`);
    else log.warn("queue worker not running — check .spin/logs/queue.log");
}

/** Stop every host process and wait for the app ports to free (dodges EADDRINUSE on re-start). */
export async function stopHostServers(meta: SpinMeta): Promise<void> {
    for (const service of HOST_SERVICE_IDS) {
        if (await stopHostProcess(meta.worktreePath, service)) log.step(`stopped ${service}`);
    }
    const optional = [effectivePort(meta, "marketing"), effectivePort(meta, "mcp")].filter(
        (port): port is number => port !== null,
    );
    await waitForPortsFree([meta.ports.api, meta.ports.admin, meta.ports.web, ...optional]);
}
