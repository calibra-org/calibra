import env from "#start/env";

/**
 * Every health threshold the console applies, in one place: the Infrastructure header pills, the
 * severity-aware charts (each series ships its band with the timeseries payload, see
 * {@link seriesBands}) and the per-shop usage table. Values are fractions (0–1) or absolute figures
 * as named. A later "configurable thresholds" change replaces this object with a settings read;
 * call sites only ever go through {@link band} / {@link levelFor}.
 */
const DEFAULT_THRESHOLDS = {
    /** Disk usage per measured mount. */
    disk: { warning: 0.8, critical: 0.9 },
    /** Host memory (MemTotal − MemAvailable) / MemTotal, or cgroup usage / limit. */
    memory: { warning: 0.85, critical: 0.95 },
    /** Host CPU busy share over the last interval. */
    cpu: { warning: 0.85, critical: 0.95 },
    /** Postgres client connections / max_connections. */
    dbConnections: { warning: 0.8, critical: 0.9 },
    /** Redis used_memory / maxmemory (only when maxmemory is set). */
    redisMemory: { warning: 0.8, critical: 0.9 },
    /** Oldest pending (runnable) job age, seconds. */
    oldestPendingSeconds: { warning: 5 * 60, critical: 30 * 60 },
    /** Runnable jobs (pending + active + delayed) waiting in one queue. */
    queueDepth: { warning: 500, critical: 5000 },
    /** Failed jobs finished in the last hour. */
    failedJobsLastHour: { warning: 1, critical: 20 },
    /** Hours since the last successful backup. */
    backupAgeHours: { warning: 26, critical: 50 },
    /** Seconds since the newest worker heartbeat. */
    workerSilenceSeconds: { warning: 3 * 60, critical: 10 * 60 },
    /** Share of 5xx over the last 5 minutes (fleet), or over a window (one shop). */
    errorRate: { warning: 0.02, critical: 0.1 },
    /** p95 request latency across every route, milliseconds. */
    p95Ms: { warning: 1000, critical: 2500 },
    /** Mean request latency of one shop, milliseconds (a mean, so tighter than the p95 band). */
    shopLatencyMs: { warning: 400, critical: 1000 },
} as const;

export type ThresholdKey = keyof typeof DEFAULT_THRESHOLDS;

export interface Band {
    warning: number;
    critical: number;
}

/** Statements running longer than this (seconds) are listed as long-running. */
export const LONG_QUERY_SECONDS = 5;

let overrides: Partial<Record<ThresholdKey, Band>> = {};

/**
 * Dev-only knob for forcing warning / critical states (screenshots, manual QA): a JSON object of
 * bands, e.g. `INFRA_THRESHOLDS_OVERRIDE={"cpu":{"warning":0.02,"critical":0.05}}`. Ignored in
 * production (read once at module load only when `NODE_ENV` is not `production`) and validated
 * here: an entry without two finite numbers is dropped.
 */
export function setThresholdOverrides(raw: string | undefined | null): void {
    overrides = {};
    if (!raw) return;
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        for (const [key, value] of Object.entries(parsed)) {
            if (!(key in DEFAULT_THRESHOLDS) || typeof value !== "object" || value === null) continue;
            const { warning, critical } = value as Record<string, unknown>;
            if (typeof warning === "number" && typeof critical === "number" && Number.isFinite(warning + critical)) {
                overrides[key as ThresholdKey] = { warning, critical };
            }
        }
    } catch {
        overrides = {};
    }
}

if (env.get("NODE_ENV") !== "production") setThresholdOverrides(env.get("INFRA_THRESHOLDS_OVERRIDE"));

/** The active band for one threshold (override → default). */
export function band(key: ThresholdKey): Band {
    return overrides[key] ?? DEFAULT_THRESHOLDS[key];
}

export type InfraLevel = "ok" | "warning" | "critical" | "unknown";

/** `value >= critical` → critical, `>= warning` → warning, else ok. `null` → unknown. */
export function levelFor(value: number | null | undefined, bandValue: Band): InfraLevel {
    if (value === null || value === undefined || !Number.isFinite(value)) return "unknown";
    if (value >= bandValue.critical) return "critical";
    if (value >= bandValue.warning) return "warning";
    return "ok";
}

const RANK: Record<InfraLevel, number> = { unknown: 0, ok: 1, warning: 2, critical: 3 };

/** The worst level of a set (unknown only when every input is unknown). */
export function worstLevel(levels: InfraLevel[]): InfraLevel {
    let worst: InfraLevel = "unknown";
    for (const level of levels) {
        if (RANK[level] > RANK[worst]) worst = level;
    }
    return worst;
}

/**
 * A chart band in the series' own unit. `direction: "above"` means higher is worse (every infra
 * metric today); `"below"` is for scores where lower is worse (the shop health score).
 */
export interface SeriesBand extends Band {
    key: string;
    direction: "above" | "below";
}

/** Context the unit conversions need (a band is a ratio; some series are counts). */
export interface BandContext {
    maxConnections?: number | null;
}

/**
 * The thresholds behind each sampled series, converted to the series' unit, so the console draws
 * the same lines the health pills judge by and never keeps a copy of a number. A series without a
 * band (request rate, TPS, Redis ops) simply has no entry.
 */
export function seriesBands(keys: readonly string[], context: BandContext = {}): SeriesBand[] {
    const out: SeriesBand[] = [];
    const above = (key: string, value: Band) => out.push({ key, direction: "above", ...value });
    for (const key of keys) {
        switch (key) {
            case "host.cpu_ratio":
                above(key, band("cpu"));
                break;
            case "host.mem_ratio":
                above(key, band("memory"));
                break;
            case "host.disk_ratio":
                above(key, band("disk"));
                break;
            case "http.p95_ms":
                above(key, band("p95Ms"));
                break;
            case "http.error_rate":
                above(key, band("errorRate"));
                break;
            case "queue.depth":
                above(key, band("queueDepth"));
                break;
            case "pg.connections": {
                const max = context.maxConnections;
                if (max && max > 0) {
                    const ratio = band("dbConnections");
                    above(key, { warning: Math.round(ratio.warning * max), critical: Math.round(ratio.critical * max) });
                }
                break;
            }
            case "tenant.error_rate":
                above(key, band("errorRate"));
                break;
            case "tenant.latency_ms":
                above(key, band("shopLatencyMs"));
                break;
            default:
                break;
        }
    }
    return out;
}
