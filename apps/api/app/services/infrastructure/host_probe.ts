import { readFile, stat, statfs } from "node:fs/promises";
import os from "node:os";

/**
 * Host figures read straight from the kernel — no shell-outs, no extra packages.
 *
 * **What it reflects when containerized.** `/proc/stat`, `/proc/loadavg`, `/proc/meminfo` and
 * `/proc/uptime` are NOT namespaced by Docker: inside the api container they report the whole VPS
 * (all CPUs, all RAM, host uptime), which is exactly what the console wants — no `/proc` bind mount
 * is needed. The container's OWN ceiling comes from cgroup v2 (`/sys/fs/cgroup/memory.max` /
 * `memory.current`, `cpu.max`) and is reported separately as `cgroup`. Disk figures come from
 * `statfs` on paths visible inside the container: a bind mount or named volume reports the
 * filesystem that backs it on the host (see `INFRA_DISK_PATHS` and RUNBOOK §Infrastructure).
 *
 * On a dev machine (api on the host, `pnpm spin`) the same reads describe the dev box / WSL VM.
 * On a platform without `/proc` (macOS) the section degrades to `unavailable: unsupported`.
 */

export interface CpuTimes {
    idle: number;
    total: number;
}

export interface DiskUsage {
    label: string;
    path: string;
    total_bytes: number;
    used_bytes: number;
    free_bytes: number;
    used_ratio: number;
}

export interface HostSnapshot {
    cpu_count: number;
    /** Busy share 0–1 over the last interval; null until two readings exist. */
    cpu_ratio: number | null;
    load: { one: number; five: number; fifteen: number };
    memory: { total_bytes: number; used_bytes: number; available_bytes: number; used_ratio: number };
    swap: { total_bytes: number; used_bytes: number };
    cgroup: { memory_limit_bytes: number | null; memory_used_bytes: number | null; cpu_limit: number | null } | null;
    disks: DiskUsage[];
    uptime_seconds: number;
    hostname: string;
    kernel: string;
}

const PROC = "/proc";

/** Parse the aggregate `cpu` line of `/proc/stat`. */
export function parseCpuTimes(stat: string): CpuTimes | null {
    const line = stat.split("\n").find((l) => l.startsWith("cpu "));
    if (!line) return null;
    const fields = line.trim().split(/\s+/).slice(1).map(Number);
    const [user = 0, nice = 0, system = 0, idle = 0, iowait = 0, irq = 0, softirq = 0, steal = 0] = fields;
    const idleAll = idle + iowait;
    return { idle: idleAll, total: user + nice + system + idleAll + irq + softirq + steal };
}

/** Busy share between two readings (0–1), or null when the clock didn't move. */
export function cpuRatio(prev: CpuTimes, next: CpuTimes): number | null {
    const total = next.total - prev.total;
    const idle = next.idle - prev.idle;
    if (total <= 0) return null;
    return Math.min(1, Math.max(0, (total - idle) / total));
}

/** `/proc/meminfo` → bytes per key (values there are kB). */
export function parseMeminfo(text: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const line of text.split("\n")) {
        const match = /^(\w+(?:\(\w+\))?):\s+(\d+)(?:\s+kB)?/.exec(line);
        if (match) out[match[1]] = Number(match[2]) * (line.includes("kB") ? 1024 : 1);
    }
    return out;
}

/**
 * Parse `INFRA_DISK_PATHS` (`label:/path,label2:/other`). A bare `/path` labels itself. Defaults to
 * the root filesystem only.
 */
export function parseDiskPaths(raw: string | undefined): Array<{ label: string; path: string }> {
    if (!raw || raw.trim() === "") return [{ label: "root", path: "/" }];
    return raw
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const idx = part.indexOf(":");
            if (idx <= 0) return { label: part, path: part };
            return { label: part.slice(0, idx), path: part.slice(idx + 1) };
        });
}

let lastCpu: { at: number; times: CpuTimes } | null = null;

async function readCpuRatio(): Promise<number | null> {
    const first = parseCpuTimes(await readFile(`${PROC}/stat`, "utf8"));
    if (!first) return null;
    const now = Date.now();
    /**
     * Reuse the previous reading when it is recent enough to be meaningful (the 60s sampler keeps
     * one fresh); otherwise take a second reading 200ms later so a cold call still answers.
     */
    if (lastCpu && now - lastCpu.at >= 1000 && now - lastCpu.at <= 5 * 60_000) {
        const ratio = cpuRatio(lastCpu.times, first);
        lastCpu = { at: now, times: first };
        return ratio;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    const second = parseCpuTimes(await readFile(`${PROC}/stat`, "utf8"));
    if (!second) return null;
    lastCpu = { at: Date.now(), times: second };
    return cpuRatio(first, second);
}

async function readOptionalNumber(path: string): Promise<number | null> {
    try {
        const text = (await readFile(path, "utf8")).trim();
        if (text === "max" || text === "") return null;
        const value = Number(text.split(/\s+/)[0]);
        return Number.isFinite(value) ? value : null;
    } catch {
        return null;
    }
}

async function readCgroup(): Promise<HostSnapshot["cgroup"]> {
    const [limit, used] = await Promise.all([
        readOptionalNumber("/sys/fs/cgroup/memory.max"),
        readOptionalNumber("/sys/fs/cgroup/memory.current"),
    ]);
    let cpuLimit: number | null = null;
    try {
        const [quota, period] = (await readFile("/sys/fs/cgroup/cpu.max", "utf8")).trim().split(/\s+/);
        if (quota !== "max" && Number(period) > 0) cpuLimit = Number(quota) / Number(period);
    } catch {
        cpuLimit = null;
    }
    /** A memory.max of "max" (or one above the host total) means "no container ceiling". */
    const hostTotal = os.totalmem();
    const effectiveLimit = limit !== null && limit < hostTotal ? limit : null;
    if (effectiveLimit === null && cpuLimit === null && used === null) return null;
    return { memory_limit_bytes: effectiveLimit, memory_used_bytes: used, cpu_limit: cpuLimit };
}

/** `statfs` every configured path, collapsing paths that live on the same device. */
export async function readDisks(paths: Array<{ label: string; path: string }>): Promise<DiskUsage[]> {
    const seen = new Set<string>();
    const out: DiskUsage[] = [];
    for (const { label, path } of paths) {
        try {
            const [fs, st] = await Promise.all([statfs(path), stat(path)]);
            const device = String(st.dev);
            if (seen.has(device)) continue;
            seen.add(device);
            const total = fs.blocks * fs.bsize;
            const free = fs.bavail * fs.bsize;
            const used = total - fs.bfree * fs.bsize;
            out.push({
                label,
                path,
                total_bytes: total,
                used_bytes: used,
                free_bytes: free,
                used_ratio: used + free > 0 ? used / (used + free) : 0,
            });
        } catch {
            continue;
        }
    }
    return out;
}

/** Full host snapshot. Throws when `/proc` is missing — callers map that to "unsupported". */
export async function readHost(diskPaths: Array<{ label: string; path: string }>): Promise<HostSnapshot> {
    const [meminfoText, loadText, uptimeText, cpu, cgroup, disks] = await Promise.all([
        readFile(`${PROC}/meminfo`, "utf8"),
        readFile(`${PROC}/loadavg`, "utf8"),
        readFile(`${PROC}/uptime`, "utf8"),
        readCpuRatio(),
        readCgroup(),
        readDisks(diskPaths),
    ]);
    const mem = parseMeminfo(meminfoText);
    const total = mem.MemTotal ?? os.totalmem();
    const available = mem.MemAvailable ?? os.freemem();
    const used = Math.max(0, total - available);
    const [one, five, fifteen] = loadText.trim().split(/\s+/).map(Number);
    return {
        cpu_count: os.availableParallelism(),
        cpu_ratio: cpu,
        load: { one: one ?? 0, five: five ?? 0, fifteen: fifteen ?? 0 },
        memory: { total_bytes: total, used_bytes: used, available_bytes: available, used_ratio: total > 0 ? used / total : 0 },
        swap: { total_bytes: mem.SwapTotal ?? 0, used_bytes: Math.max(0, (mem.SwapTotal ?? 0) - (mem.SwapFree ?? 0)) },
        cgroup,
        disks,
        uptime_seconds: Math.round(Number(uptimeText.trim().split(/\s+/)[0]) || os.uptime()),
        hostname: os.hostname(),
        kernel: os.release(),
    };
}
