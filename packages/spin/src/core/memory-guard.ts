import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";

import { hostLogFile, isPidAlive, readPid, readSpawnManifest, restartHostProcess } from "./host-process";
import type { SpinMeta } from "./meta";

const execFileAsync = promisify(execFile);

/**
 * Memory guard for the host `next dev` servers. Turbopack's dev server grows without bound over a
 * long session (12.7 GB RSS after 13.5 h was measured on a spin), and past a few GB every request
 * pays for it in GC pauses. The guard runs inside the spin agent — the one long-lived process a
 * spin already has — and, when a Next service's process group passes the threshold **while idle**,
 * restarts that one service through the same {@link restartHostProcess} the panel's restart button
 * uses. Nothing else supervises: no second watcher, no pid bookkeeping of its own.
 *
 * Idle = the service's log has been silent for `idleSeconds`. `next dev` logs every request and
 * every compile, so a quiet log means nobody is waiting on it; a busy server is left alone even
 * above the threshold and gets restarted at the next quiet moment.
 */

/** The services the guard watches: the three Next dev servers. The api/queue are not Turbopack. */
export const GUARDED_SERVICES = ["admin", "web", "platform", "marketing"] as const;

export interface MemoryGuardConfig {
    enabled: boolean;
    /** Restart above this resident set size, summed over the service's process group. */
    maxRssMb: number;
    /** How long the service's log must have been silent before a restart. */
    idleSeconds: number;
    /** How often the agent checks. */
    intervalSeconds: number;
    /** Minimum time between a service's (re)start and the guard restarting it. */
    cooldownSeconds: number;
}

export const DEFAULT_MEMORY_GUARD: MemoryGuardConfig = {
    enabled: true,
    maxRssMb: 6144,
    idleSeconds: 120,
    intervalSeconds: 30,
    cooldownSeconds: 600,
};

/** Meta-level overrides (`memoryGuard` in `.claude/spin/<slug>.json`). */
export type MemoryGuardOverrides = Partial<Pick<MemoryGuardConfig, "enabled" | "maxRssMb" | "idleSeconds">>;

function positiveNumber(raw: string | undefined): number | undefined {
    if (raw === undefined || raw.trim() === "") return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Resolve the guard's settings: defaults, then the meta's `memoryGuard`, then env
 * (`SPIN_MEMORY_GUARD=off`, `SPIN_MEMORY_GUARD_MAX_RSS_MB`, `SPIN_MEMORY_GUARD_IDLE_SECONDS`).
 */
export function resolveMemoryGuardConfig(
    meta: MemoryGuardOverrides | undefined,
    env: Record<string, string | undefined> = process.env,
): MemoryGuardConfig {
    const config: MemoryGuardConfig = { ...DEFAULT_MEMORY_GUARD };
    if (meta?.enabled !== undefined) config.enabled = meta.enabled;
    if (meta?.maxRssMb !== undefined && meta.maxRssMb > 0) config.maxRssMb = meta.maxRssMb;
    if (meta?.idleSeconds !== undefined && meta.idleSeconds > 0) config.idleSeconds = meta.idleSeconds;

    const toggle = env.SPIN_MEMORY_GUARD?.trim().toLowerCase();
    if (toggle !== undefined && toggle !== "") config.enabled = !["0", "off", "false", "no"].includes(toggle);
    config.maxRssMb = positiveNumber(env.SPIN_MEMORY_GUARD_MAX_RSS_MB) ?? config.maxRssMb;
    config.idleSeconds = positiveNumber(env.SPIN_MEMORY_GUARD_IDLE_SECONDS) ?? config.idleSeconds;
    return config;
}

export interface GuardSample {
    rssMb: number;
    /** ms epoch of the service's last log write. */
    lastActivityAt: number;
    /** ms epoch the service was last (re)started. */
    startedAt: number;
    now: number;
}

export type GuardDecision = "ok" | "busy" | "cooldown" | "restart";

/** Pure decision table — kept separate from the I/O so it can be tested exhaustively. */
export function decideGuardAction(config: MemoryGuardConfig, sample: GuardSample): GuardDecision {
    if (sample.rssMb <= config.maxRssMb) return "ok";
    if (sample.now - sample.startedAt < config.cooldownSeconds * 1000) return "cooldown";
    if (sample.now - sample.lastActivityAt < config.idleSeconds * 1000) return "busy";
    return "restart";
}

/**
 * Sum `ps -A -o pgid=,rss=` rows for one process group, in MB. The host processes are spawned
 * detached as group leaders, so the group holds pnpm, `next dev` and its `next-server` worker.
 */
export function groupRssMbFromPs(psOutput: string, pgid: number): number {
    let kb = 0;
    for (const line of psOutput.split("\n")) {
        const [group, rss] = line.trim().split(/\s+/).map(Number);
        if (group === pgid && Number.isFinite(rss)) kb += rss as number;
    }
    return Math.round(kb / 1024);
}

async function groupRssMb(pgid: number): Promise<number> {
    const { stdout } = await execFileAsync("ps", ["-A", "-o", "pgid=,rss="]);
    return groupRssMbFromPs(stdout, pgid);
}

type GuardLog = (message: string) => void;

/** One pass over the guarded services. Returns the services it restarted. */
export async function checkMemoryOnce(
    meta: SpinMeta,
    config: MemoryGuardConfig,
    logLine: GuardLog,
    now: () => number = Date.now,
): Promise<string[]> {
    const restarted: string[] = [];
    for (const service of GUARDED_SERVICES) {
        const pid = await readPid(meta.worktreePath, service);
        if (pid === null || !isPidAlive(pid)) continue;
        const manifest = await readSpawnManifest(meta.worktreePath, service);
        if (!manifest) continue;
        const rssMb = await groupRssMb(pid);
        const logStat = await stat(hostLogFile(meta.worktreePath, service)).catch(() => null);
        const sample: GuardSample = {
            rssMb,
            lastActivityAt: logStat?.mtimeMs ?? manifest.startedAt,
            startedAt: manifest.startedAt,
            now: now(),
        };
        const decision = decideGuardAction(config, sample);
        if (decision !== "restart") continue;

        const idleFor = Math.round((sample.now - sample.lastActivityAt) / 1000);
        logLine(
            `memory guard: restarting ${service} — RSS ${rssMb} MB > ${config.maxRssMb} MB, idle ${idleFor}s (pid ${pid}). ` +
                "Disable with SPIN_MEMORY_GUARD=off.",
        );
        try {
            const result = await restartHostProcess(meta.worktreePath, service);
            logLine(`memory guard: ${service} restarted (pid ${result.pid})`);
            restarted.push(service);
        } catch (err) {
            logLine(`memory guard: restarting ${service} failed — ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    return restarted;
}

/**
 * Start the periodic guard. `loadMeta` is re-read every tick so a `memoryGuard` edit in the meta
 * applies without restarting the agent. Returns a stop function.
 */
export function startMemoryGuard(loadMeta: () => Promise<SpinMeta>, logLine: GuardLog): () => void {
    let running = false;
    const initial = resolveMemoryGuardConfig(undefined);
    const tick = async () => {
        if (running) return;
        running = true;
        try {
            const meta = await loadMeta();
            const config = resolveMemoryGuardConfig(meta.memoryGuard);
            if (config.enabled) await checkMemoryOnce(meta, config, logLine);
        } catch (err) {
            logLine(`memory guard: check failed — ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            running = false;
        }
    };
    const timer = setInterval(() => void tick(), initial.intervalSeconds * 1000);
    timer.unref();
    return () => clearInterval(timer);
}
