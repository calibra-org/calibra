import db from "@adonisjs/lucid/services/db";

import type { InfraCheck } from "#services/infrastructure/infrastructure_service";
import { memo } from "#services/infrastructure/memo";
import { RANGES, type InfraRange, type SampleRow } from "#services/infrastructure/samples";
import type { InfraLevel } from "#services/infrastructure/thresholds";

/**
 * The incident timeline behind Infrastructure → Overview: every time a health check changes level
 * (ok → warning, warning → critical, back to ok), the sampler stores ONE `check.level` row in
 * `infra_samples` — value = the level's rank, labels = `{ check, label, from, value }`. Only
 * transitions are written, so a quiet box adds nothing and a flapping one adds a row per flip.
 *
 * The previous levels live in memory and are re-seeded from the newest stored row per check on
 * the first tick after a restart, so a deploy never re-announces a warning that was already open
 * (Roomelo's in-memory "pending" map resets on restart — this one doesn't). `unknown` (a source
 * that didn't answer) is not a transition: an unreachable Docker proxy never "resolves" an
 * incident it can't see.
 */

const RANK: Record<InfraLevel, number> = { unknown: 0, ok: 1, warning: 2, critical: 3 };
const LEVEL_BY_RANK: InfraLevel[] = ["unknown", "ok", "warning", "critical"];

let previous: Map<string, InfraLevel> | null = null;

function idOf(check: Pick<InfraCheck, "key" | "label">): string {
    return check.key === "disk" || check.key === "queue_depth" ? `${check.key}:${check.label ?? ""}` : check.key;
}

/** Last stored level per check id (only the newest transition row of each, within retention). */
async function seed(): Promise<Map<string, InfraLevel>> {
    const rows = (
        await db.connection("postgres_admin").rawQuery(
            `SELECT DISTINCT ON (labels->>'id') labels->>'id' AS id, value
             FROM infra_samples
             WHERE key = 'check.level'
             ORDER BY labels->>'id', ts DESC`,
        )
    ).rows as Array<{ id: string; value: number }>;
    return new Map(rows.map((r) => [r.id, LEVEL_BY_RANK[Number(r.value)] ?? "unknown"]));
}

/**
 * Compare this tick's checks with the last known levels and return the transition rows to write.
 * A check seen for the first time is recorded only when it isn't `ok` (a fresh install starts
 * quiet instead of with a dozen "ok" rows).
 */
export async function transitions(checks: InfraCheck[]): Promise<SampleRow[]> {
    if (!previous) previous = await seed();
    const rows: SampleRow[] = [];
    for (const check of checks) {
        if (check.level === "unknown") continue;
        const id = idOf(check);
        const before = previous.get(id);
        if (before === check.level) continue;
        if (before === undefined && check.level === "ok") {
            previous.set(id, "ok");
            continue;
        }
        previous.set(id, check.level);
        rows.push({
            key: "check.level",
            value: RANK[check.level],
            labels: {
                id,
                check: check.key,
                label: check.label ?? "",
                from: before ?? "ok",
                value: check.value === null ? "" : String(Math.round(check.value * 10_000) / 10_000),
            },
        });
    }
    return rows;
}

/** Test seam: forget the in-memory levels (the next tick re-seeds from the table). */
export function resetHealthEvents(): void {
    previous = null;
}

export interface HealthIncident {
    id: string;
    check: string;
    label: string | null;
    /** Worst level reached while open. */
    peak: "warning" | "critical";
    started_at: string;
    /** Null while still open. */
    resolved_at: string | null;
    duration_seconds: number;
    /** The check's value when it reached its peak (ratio, ms, count … as the check measures). */
    peak_value: number | null;
    /** Every level change inside the incident, oldest first. */
    steps: Array<{ at: string; level: InfraLevel; value: number | null }>;
}

/**
 * Transitions folded into incidents: an incident opens when a check leaves `ok` and closes when
 * it returns to `ok`; escalations and de-escalations in between are its steps. Incidents that
 * started before the window but were still open inside it are included (seeded from the newest
 * transition before the window). Newest first, at most 50.
 */
export function healthEvents(range: InfraRange) {
    return memo(`infra:events:${range}`, 15_000, async () => {
        const { seconds } = RANGES[range];
        const rows = (
            await db.connection("postgres_admin").rawQuery(
                `(SELECT DISTINCT ON (labels->>'id') ts, value, labels
                  FROM infra_samples
                  WHERE key = 'check.level' AND ts < now() - make_interval(secs => ?)
                  ORDER BY labels->>'id', ts DESC)
                 UNION ALL
                 (SELECT ts, value, labels FROM infra_samples
                  WHERE key = 'check.level' AND ts >= now() - make_interval(secs => ?))
                 ORDER BY ts`,
                [seconds, seconds],
            )
        ).rows as Array<{ ts: Date; value: number; labels: Record<string, string> }>;

        const windowStart = Date.now() - seconds * 1000;
        const open = new Map<string, HealthIncident>();
        const done: HealthIncident[] = [];
        for (const row of rows) {
            const id = row.labels.id;
            const level = LEVEL_BY_RANK[Number(row.value)] ?? "unknown";
            const at = new Date(row.ts).toISOString();
            const value = row.labels.value === "" || row.labels.value === undefined ? null : Number(row.labels.value);
            const current = open.get(id);
            if (level === "ok") {
                if (current) {
                    current.resolved_at = at;
                    current.steps.push({ at, level, value });
                    open.delete(id);
                    if (Date.parse(at) >= windowStart) done.push(current);
                }
                continue;
            }
            if (level !== "warning" && level !== "critical") continue;
            if (!current) {
                open.set(id, {
                    id,
                    check: row.labels.check,
                    label: row.labels.label || null,
                    peak: level,
                    started_at: at,
                    resolved_at: null,
                    duration_seconds: 0,
                    peak_value: value,
                    steps: [{ at, level, value }],
                });
                continue;
            }
            current.steps.push({ at, level, value });
            if (RANK[level] > RANK[current.peak]) {
                current.peak = level;
                current.peak_value = value;
            }
        }
        const now = Date.now();
        const incidents = [...done, ...open.values()]
            .map((i) => ({
                ...i,
                duration_seconds: Math.round(
                    ((i.resolved_at ? Date.parse(i.resolved_at) : now) - Date.parse(i.started_at)) / 1000,
                ),
            }))
            .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
            .slice(0, 50);
        return {
            range,
            generated_at: new Date().toISOString(),
            open: incidents.filter((i) => i.resolved_at === null).length,
            incidents,
        };
    });
}
