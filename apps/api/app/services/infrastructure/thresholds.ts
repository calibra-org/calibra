/**
 * Every health threshold the Infrastructure overview applies, in one place. Values are fractions
 * (0–1) or absolute figures as named. A later "configurable thresholds" change replaces this
 * object with a settings read; call sites only ever go through {@link levelFor}.
 */
export const INFRA_THRESHOLDS = {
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
    /** Failed jobs finished in the last hour. */
    failedJobsLastHour: { warning: 1, critical: 20 },
    /** Hours since the last successful backup. */
    backupAgeHours: { warning: 26, critical: 50 },
    /** Seconds since the newest worker heartbeat. */
    workerSilenceSeconds: { warning: 3 * 60, critical: 10 * 60 },
    /** Share of 5xx over the last 5 minutes. */
    errorRate: { warning: 0.02, critical: 0.1 },
    /** Statements running longer than this (seconds) are listed as long-running. */
    longQuerySeconds: 5,
} as const;

export type InfraLevel = "ok" | "warning" | "critical" | "unknown";

/** `value >= critical` → critical, `>= warning` → warning, else ok. `null` → unknown. */
export function levelFor(value: number | null | undefined, band: { warning: number; critical: number }): InfraLevel {
    if (value === null || value === undefined || !Number.isFinite(value)) return "unknown";
    if (value >= band.critical) return "critical";
    if (value >= band.warning) return "warning";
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
