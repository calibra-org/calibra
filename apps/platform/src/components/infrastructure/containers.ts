import type { InfraContainer, InfraLevel } from "#/lib/types";

/**
 * How a container reads in the Containers tab, decided once from Docker's `state`, `health` and
 * `status` ("Exited (137) 2 hours ago"). Pure, so the rules are unit-tested.
 */
export type StatusWord =
    | "healthy"
    | "running"
    | "starting"
    | "unhealthy"
    | "restarting"
    | "dead"
    | "exited"
    | "exitedCode"
    | "paused"
    | "other";

export type StatusBucket = "healthy" | "running" | "starting" | "unhealthy" | "restarting" | "exited" | "failed" | "other";

export interface ContainerStatus {
    level: InfraLevel;
    /** Message key under `Infra.containers.status` for the pill (`healthy`, `exitedCode`…). */
    word: StatusWord;
    /** Exit code of a stopped container (for `exitedCode`), else null. */
    code: number | null;
    /** Bucket for the summary line. */
    bucket: StatusBucket;
    /** Sort rank: problems first (0), then in-between states (1), then the rest (2). */
    rank: number;
}

/** The exit code Docker prints in `status` for a stopped container, or null. */
export function exitCode(status: string): number | null {
    const match = /\bExited \((-?\d+)\)/i.exec(status);
    return match ? Number(match[1]) : null;
}

export function containerStatus(c: Pick<InfraContainer, "state" | "health" | "status">): ContainerStatus {
    if (c.state === "running") {
        if (c.health === "unhealthy") return { level: "critical", word: "unhealthy", code: null, bucket: "unhealthy", rank: 0 };
        if (c.health === "starting") return { level: "warning", word: "starting", code: null, bucket: "starting", rank: 1 };
        if (c.health === "healthy") return { level: "ok", word: "healthy", code: null, bucket: "healthy", rank: 2 };
        return { level: "ok", word: "running", code: null, bucket: "running", rank: 2 };
    }
    if (c.state === "restarting") return { level: "critical", word: "restarting", code: null, bucket: "restarting", rank: 0 };
    if (c.state === "dead") return { level: "critical", word: "dead", code: null, bucket: "failed", rank: 0 };
    if (c.state === "exited") {
        /** A health status on a stopped container is stale; the exit code is what matters. */
        const code = exitCode(c.status);
        if (code === null) return { level: "unknown", word: "exited", code: null, bucket: "exited", rank: 1 };
        if (code === 0) return { level: "unknown", word: "exitedCode", code, bucket: "exited", rank: 2 };
        return { level: "critical", word: "exitedCode", code, bucket: "failed", rank: 0 };
    }
    if (c.state === "paused") return { level: "warning", word: "paused", code: null, bucket: "other", rank: 1 };
    return { level: "unknown", word: "other", code: null, bucket: "other", rank: 1 };
}

const BUCKET_ORDER: StatusBucket[] = ["failed", "unhealthy", "restarting", "starting", "healthy", "running", "exited", "other"];

const BUCKET_LEVEL: Record<StatusBucket, InfraLevel> = {
    healthy: "ok",
    running: "ok",
    starting: "warning",
    unhealthy: "critical",
    restarting: "critical",
    exited: "unknown",
    failed: "critical",
    other: "warning",
};

/** Counts per bucket (message key `Infra.containers.bucket.<key>`), non-empty only, worst first. */
export function containerSummary(items: InfraContainer[]): Array<{ key: StatusBucket; count: number; level: InfraLevel }> {
    const counts = new Map<StatusBucket, number>();
    for (const c of items) {
        const { bucket } = containerStatus(c);
        counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    }
    return BUCKET_ORDER.filter((b) => (counts.get(b) ?? 0) > 0).map((b) => ({
        key: b,
        count: counts.get(b) ?? 0,
        level: BUCKET_LEVEL[b],
    }));
}
