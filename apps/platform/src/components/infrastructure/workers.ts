import type { InfraLevel } from "#/lib/types";

import { secondsSince } from "./format";

/**
 * Worker heartbeats → what an operator needs to know: which roles have a live worker, which
 * queues have nobody consuming them, and the stopped workers kept only for context.
 *
 * Each `queue:work` container writes one heartbeat a minute, labelled with its hostname (the
 * container id) and its `--queue=` list, and the API returns every worker seen in the last 24 h.
 * A deploy or a container restart replaces the container, so the old id stops beating while a new
 * one starts: a stopped worker is normal history, not an incident. What *is* an incident:
 * - a role (a `--queue=` set) with no live worker: its queues are not being consumed;
 * - a role that lost workers recently without replacements (more of its workers went silent in the
 *   last {@link RECENT_SECONDS} than are live now).
 *
 * A role with no live worker whose every queue another live role consumes was retired (the worker
 * command changed in a deploy): its workers join the stopped list instead of raising an alarm.
 *
 * The heartbeat carries no start time or image tag, so "replaced by a deploy" vs "crashed" is
 * inferred from counts, not known.
 */

/** Seconds between heartbeats (`start/schedules.ts`). */
export const HEARTBEAT_SECONDS = 60;
/** Live = heard from within three heartbeats. */
export const LIVE_SECONDS = 3 * HEARTBEAT_SECONDS;
/** A worker that stopped within this window counts as "recently stopped". */
export const RECENT_SECONDS = 10 * 60;

export interface WorkerBeat {
    worker: string;
    last_seen_at: string;
    queues: string | null;
}

export interface WorkerRole {
    /** The normalized `--queue=` list, e.g. `default,exports,imports,messages`. */
    key: string;
    queues: string[];
    live: WorkerBeat[];
    stopped: WorkerBeat[];
    /** Newest heartbeat of any worker in the role. */
    lastSeenAt: string;
    level: InfraLevel;
    /** Why the level is not ok: no live worker, or workers lost without replacement. */
    problem: "none" | "noLiveWorker" | "lostWorkers";
}

export interface WorkerReport {
    roles: WorkerRole[];
    stopped: WorkerBeat[];
    /** Live workers consuming each queue name. */
    consumers: Map<string, number>;
    liveCount: number;
}

/** The queues a worker consumes; a worker started without `--queue=` consumes `default`. */
export function queuesOf(beat: Pick<WorkerBeat, "queues">): string[] {
    const list = (beat.queues ?? "default")
        .split(",")
        .map((q) => q.trim())
        .filter(Boolean);
    return [...new Set(list.length > 0 ? list : ["default"])].sort();
}

export function isLive(beat: WorkerBeat, now: number): boolean {
    return secondsSince(beat.last_seen_at, now) < LIVE_SECONDS;
}

function newest(beats: WorkerBeat[]): string {
    return beats.reduce((max, b) => (b.last_seen_at > max ? b.last_seen_at : max), beats[0]?.last_seen_at ?? "");
}

export function workerReport(beats: WorkerBeat[], now: number): WorkerReport {
    const byRole = new Map<string, WorkerBeat[]>();
    for (const beat of beats) {
        const key = queuesOf(beat).join(",");
        byRole.set(key, [...(byRole.get(key) ?? []), beat]);
    }

    const all: WorkerRole[] = [...byRole.entries()].map(([key, members]) => {
        const live = members.filter((b) => isLive(b, now));
        const stopped = members.filter((b) => !isLive(b, now));
        const recentlyStopped = stopped.filter((b) => secondsSince(b.last_seen_at, now) < RECENT_SECONDS).length;
        let problem: WorkerRole["problem"] = "none";
        if (live.length === 0) problem = "noLiveWorker";
        else if (recentlyStopped > live.length) problem = "lostWorkers";
        return {
            key,
            queues: key.split(","),
            live,
            stopped,
            lastSeenAt: newest(members),
            level: problem === "noLiveWorker" ? "critical" : problem === "lostWorkers" ? "warning" : "ok",
            problem,
        };
    });

    const consumers = new Map<string, number>();
    for (const role of all) {
        for (const queue of role.queues) consumers.set(queue, (consumers.get(queue) ?? 0) + role.live.length);
    }
    const retired = (role: WorkerRole) => role.live.length === 0 && role.queues.every((q) => (consumers.get(q) ?? 0) > 0);
    const roles = all.filter((role) => !retired(role));

    /** Problems first, then the role consuming the most queues (the main worker), then by name. */
    const rank = { critical: 0, warning: 1, unknown: 2, ok: 3 } as const;
    roles.sort((a, b) => rank[a.level] - rank[b.level] || b.queues.length - a.queues.length || a.key.localeCompare(b.key));

    const stopped = all.flatMap((r) => r.stopped).sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
    return { roles, stopped, consumers, liveCount: roles.reduce((sum, r) => sum + r.live.length, 0) };
}
