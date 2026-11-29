/**
 * Container figures through a READ-ONLY Docker socket proxy (`INFRA_DOCKER_URL`, prod:
 * `tecnativa/docker-socket-proxy` with `CONTAINERS=1`, every other section and `POST` denied).
 * The api never touches `/var/run/docker.sock`; it only issues three GETs:
 *
 *   GET /containers/json?all=1&filters={"label":["com.docker.compose.project=<p>"]}
 *   GET /containers/{id}/json          (restart count, started-at, health — Env is never read)
 *   GET /containers/{id}/stats?stream=false&one-shot=true   (only for running containers)
 *
 * Per-container calls run in parallel, each with its own short timeout, so one wedged container
 * delays nothing but its own row (its stats come back null). The inspect payload carries the
 * container's environment; this module picks a fixed set of fields and drops the rest at parse
 * time, so env values can never reach a response, a log line or the samples table.
 */

const LIST_TIMEOUT_MS = 1500;
const DETAIL_TIMEOUT_MS = 2500;

export interface ContainerRow {
    id: string;
    name: string;
    service: string | null;
    image: string;
    tag: string | null;
    revision: string | null;
    state: string;
    health: string | null;
    status: string;
    started_at: string | null;
    uptime_seconds: number | null;
    restarts: number | null;
    cpu_ratio: number | null;
    memory_used_bytes: number | null;
    memory_limit_bytes: number | null;
    network_rx_bytes: number | null;
    network_tx_bytes: number | null;
}

interface ListItem {
    Id: string;
    Names?: string[];
    Image?: string;
    State?: string;
    Status?: string;
    Labels?: Record<string, string>;
}

interface InspectPick {
    restarts: number | null;
    startedAt: string | null;
    health: string | null;
}

interface StatsPick {
    cpuRatio: number | null;
    memUsed: number | null;
    memLimit: number | null;
    rx: number | null;
    tx: number | null;
    cpuTotal: number;
    sysTotal: number;
}

/** Raised for a non-2xx proxy answer (403 = the proxy denies that section). */
export class DockerProxyError extends Error {
    constructor(readonly status: number) {
        super(`docker proxy answered ${status}`);
        this.name = "DockerProxyError";
    }
}

async function getJson<T>(base: string, path: string, timeoutMs: number): Promise<T> {
    const res = await fetch(new URL(path, base.endsWith("/") ? base : `${base}/`), {
        method: "GET",
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
        await res.body?.cancel();
        throw new DockerProxyError(res.status);
    }
    return (await res.json()) as T;
}

/** Split `registry/repo:tag@sha256:…` into image + tag (digest-only refs have no tag). */
export function splitImage(ref: string): { image: string; tag: string | null } {
    const withoutDigest = ref.split("@")[0];
    const slash = withoutDigest.lastIndexOf("/");
    const colon = withoutDigest.lastIndexOf(":");
    if (colon > slash) return { image: withoutDigest.slice(0, colon), tag: withoutDigest.slice(colon + 1) };
    return { image: withoutDigest, tag: null };
}

/** Docker's stats → CPU share of the WHOLE host (0–1), memory net of page cache, summed net I/O. */
export function pickStats(raw: Record<string, any>, previous?: { cpu: number; sys: number }): StatsPick {
    const cpu = raw.cpu_stats ?? {};
    const pre = raw.precpu_stats ?? {};
    const cpuTotal = Number(cpu.cpu_usage?.total_usage ?? 0);
    const sysTotal = Number(cpu.system_cpu_usage ?? 0);
    /**
     * `one-shot=true` leaves `precpu_stats` empty, so the previous reading of the same container
     * (kept by {@link readContainers}) is the baseline; a payload that does carry `precpu_stats`
     * (older engines, or a test fixture) uses it directly.
     */
    const base =
        Number(pre.system_cpu_usage ?? 0) > 0
            ? { cpu: Number(pre.cpu_usage?.total_usage ?? 0), sys: Number(pre.system_cpu_usage) }
            : previous;
    const cpuDelta = base ? cpuTotal - base.cpu : 0;
    const sysDelta = base ? sysTotal - base.sys : 0;
    const cpuRatio = base && sysDelta > 0 && cpuDelta >= 0 ? Math.min(1, cpuDelta / sysDelta) : null;
    const mem = raw.memory_stats ?? {};
    const cache = Number(mem.stats?.inactive_file ?? mem.stats?.total_inactive_file ?? mem.stats?.cache ?? 0);
    const memUsed = typeof mem.usage === "number" ? Math.max(0, mem.usage - cache) : null;
    const memLimit = typeof mem.limit === "number" && mem.limit > 0 ? mem.limit : null;
    let rx: number | null = null;
    let tx: number | null = null;
    if (raw.networks && typeof raw.networks === "object") {
        rx = 0;
        tx = 0;
        for (const net of Object.values(raw.networks) as Array<{ rx_bytes?: number; tx_bytes?: number }>) {
            rx += Number(net.rx_bytes ?? 0);
            tx += Number(net.tx_bytes ?? 0);
        }
    }
    return { cpuRatio, memUsed, memLimit, rx, tx, cpuTotal, sysTotal };
}

/** Last cumulative CPU counters per container id — the baseline for the next one-shot reading. */
const lastCpu = new Map<string, { cpu: number; sys: number; at: number }>();
const CPU_BASELINE_MAX_AGE_MS = 10 * 60_000;

/** Only these inspect fields are read; the rest of the payload (incl. `Config.Env`) is discarded. */
export function pickInspect(raw: Record<string, any>): InspectPick {
    const state = raw.State ?? {};
    const startedAt = typeof state.StartedAt === "string" && !state.StartedAt.startsWith("0001") ? state.StartedAt : null;
    return {
        restarts: typeof raw.RestartCount === "number" ? raw.RestartCount : null,
        startedAt,
        health: typeof state.Health?.Status === "string" ? state.Health.Status : null,
    };
}

/** List + inspect + stats for the stack's containers (see module doc). */
export async function readContainers(baseUrl: string, project: string | undefined): Promise<ContainerRow[]> {
    const filters = project
        ? `&filters=${encodeURIComponent(JSON.stringify({ label: [`com.docker.compose.project=${project}`] }))}`
        : "";
    const list = await getJson<ListItem[]>(baseUrl, `containers/json?all=1${filters}`, LIST_TIMEOUT_MS);
    for (const [id, reading] of lastCpu) {
        if (Date.now() - reading.at > CPU_BASELINE_MAX_AGE_MS) lastCpu.delete(id);
    }

    return Promise.all(
        list.map(async (item): Promise<ContainerRow> => {
            const running = item.State === "running";
            const [inspect, stats] = await Promise.all([
                getJson<Record<string, any>>(baseUrl, `containers/${item.Id}/json`, DETAIL_TIMEOUT_MS)
                    .then(pickInspect)
                    .catch(() => null),
                running
                    ? getJson<Record<string, any>>(
                          baseUrl,
                          `containers/${item.Id}/stats?stream=false&one-shot=true`,
                          DETAIL_TIMEOUT_MS,
                      )
                          .then((raw) => {
                              const prev = lastCpu.get(item.Id);
                              const fresh = prev && Date.now() - prev.at <= CPU_BASELINE_MAX_AGE_MS ? prev : undefined;
                              const picked = pickStats(raw, fresh);
                              if (picked.sysTotal > 0)
                                  lastCpu.set(item.Id, { cpu: picked.cpuTotal, sys: picked.sysTotal, at: Date.now() });
                              return picked;
                          })
                          .catch(() => null)
                    : Promise.resolve(null),
            ]);
            const labels = item.Labels ?? {};
            const { image, tag } = splitImage(item.Image ?? "");
            const startedAt = running ? (inspect?.startedAt ?? null) : null;
            return {
                id: item.Id.slice(0, 12),
                name: (item.Names?.[0] ?? item.Id).replace(/^\//, ""),
                service: labels["com.docker.compose.service"] ?? null,
                image,
                tag,
                revision: labels["org.opencontainers.image.revision"] ?? null,
                state: item.State ?? "unknown",
                health: inspect?.health ?? null,
                status: item.Status ?? "",
                started_at: startedAt,
                uptime_seconds: startedAt ? Math.max(0, Math.round((Date.now() - Date.parse(startedAt)) / 1000)) : null,
                restarts: inspect?.restarts ?? null,
                cpu_ratio: stats?.cpuRatio ?? null,
                memory_used_bytes: stats?.memUsed ?? null,
                memory_limit_bytes: stats?.memLimit ?? null,
                network_rx_bytes: stats?.rx ?? null,
                network_tx_bytes: stats?.tx ?? null,
            };
        }),
    ).then((rows) => rows.sort((a, b) => (a.service ?? a.name).localeCompare(b.service ?? b.name)));
}
