"use client";

import { useLocale, useTranslations } from "next-intl";

import { bandFor } from "#/components/charts/severity";
import { InlineEmpty, Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, Gauge, Inbox, Users } from "#/icons";
import { formatBytes, formatCount, formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { useInfraQueues, useInfraSeries } from "#/lib/queries";
import type { InfraLevel } from "#/lib/types";

import { formatDecimal, formatDuration, formatPercent } from "./format";
import { InfraChart, pickSeries } from "./InfraChart";
import { LevelPill, SortableTable, Unavailable, useInfraLive } from "./primitives";

/** A worker is "live" when its heartbeat is under 3 minutes old, stale up to 10, then stopped. */
function workerLevel(lastSeen: string, now: number): InfraLevel {
    const age = (now - Date.parse(lastSeen)) / 1000;
    if (age < 180) return "ok";
    if (age < 600) return "warning";
    return "critical";
}

/** Redis & Queues: Redis INFO, per-queue backlog, workers, failed jobs, schedules + cron runs. */
export function QueuesTab() {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const { paused, range } = useInfraLive();
    const query = useInfraQueues(paused);
    const series = useInfraSeries("queues", range, paused);
    const data = query.data;
    const now = data ? Date.parse(data.generated_at) : 0;

    if (!data) {
        return (
            <StatGrid>
                {["a", "b", "c", "d", "e", "f"].map((k) => (
                    <Skeleton key={k} className="h-[8.375rem] rounded-lg" />
                ))}
            </StatGrid>
        );
    }
    const { redis, queues } = data;
    const keys = redis.available ? (redis.keyspace ?? []).reduce((sum, db) => sum + db.keys, 0) : 0;

    return (
        <div className="flex flex-col gap-5">
            {redis.available ? (
                <StatGrid>
                    <StatTile
                        label={t("redis.memory")}
                        icon={Gauge}
                        value={formatBytes(redis.used_memory_bytes ?? 0, locale)}
                        sub={
                            redis.max_memory_bytes
                                ? t("redis.ofMax", {
                                      max: formatBytes(redis.max_memory_bytes, locale),
                                      ratio: formatPercent((redis.used_memory_bytes ?? 0) / redis.max_memory_bytes, locale),
                                  })
                                : t("tile.noMax")
                        }
                    />
                    <StatTile
                        label={t("redis.policy")}
                        icon={Gauge}
                        value={<bdi dir="ltr">{redis.eviction_policy}</bdi>}
                        sub={t("redis.evicted", { count: formatNumber(redis.evicted_keys ?? 0, locale) })}
                    />
                    <StatTile
                        label={t("redis.keys")}
                        icon={Inbox}
                        value={formatCount(keys, locale)}
                        sub={(redis.keyspace ?? []).map((db) => `${db.db}: ${formatNumber(db.keys, locale)}`).join(" · ") || "—"}
                    />
                    <StatTile
                        label={t("redis.hitRate")}
                        icon={Activity}
                        value={formatPercent(redis.hit_ratio, locale, 1)}
                        sub={t("redis.sinceStart", { uptime: formatDuration(redis.uptime_seconds, locale) })}
                    />
                    <StatTile
                        label={t("redis.clients")}
                        icon={Users}
                        value={formatCount(redis.connected_clients ?? 0, locale)}
                        sub={t("redis.blocked", { count: formatNumber(redis.blocked_clients ?? 0, locale) })}
                    />
                    <StatTile
                        label={t("redis.ops")}
                        icon={Activity}
                        value={redis.ops_per_sec ? formatDecimal(redis.ops_per_sec, locale, 0) : formatCount(0, locale)}
                        sub={<bdi dir="ltr">Redis {redis.version}</bdi>}
                    />
                </StatGrid>
            ) : (
                <Panel title="Redis">
                    <Unavailable reason={redis.reason} />
                </Panel>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
                <InfraChart
                    title={t("chart.queueDepth")}
                    series={pickSeries(series.data?.series, "queue.depth", "queue")}
                    range={range}
                    format={(v) => formatDecimal(v, locale, 0)}
                    loading={series.isLoading}
                    band={bandFor(series.data?.thresholds, "queue.depth")}
                />
                <InfraChart
                    title={t("chart.redisMemory")}
                    series={pickSeries(series.data?.series, "redis.used_bytes", undefined, t("chart.redisMemory"))}
                    range={range}
                    format={(v) => formatBytes(v, locale)}
                    loading={series.isLoading}
                />
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
                <Panel title={t("queues.title")} description={t("queues.hint")} flush className="xl:col-span-2">
                    {queues.available ? (
                        <SortableTable
                            label={t("queues.title")}
                            rows={queues.queues ?? []}
                            rowKey={(r) => r.name}
                            columns={[
                                {
                                    key: "name",
                                    header: t("queues.queue"),
                                    sortValue: (r) => r.name,
                                    cell: (r) => <bdi dir="ltr">{r.name}</bdi>,
                                },
                                {
                                    key: "pending",
                                    header: t("queues.pending"),
                                    numeric: true,
                                    sortValue: (r) => r.pending,
                                    cell: (r) => formatNumber(r.pending, locale),
                                },
                                {
                                    key: "active",
                                    header: t("queues.active"),
                                    numeric: true,
                                    sortValue: (r) => r.active,
                                    cell: (r) => formatNumber(r.active, locale),
                                },
                                {
                                    key: "delayed",
                                    header: t("queues.delayed"),
                                    numeric: true,
                                    sortValue: (r) => r.delayed,
                                    cell: (r) => formatNumber(r.delayed, locale),
                                },
                                {
                                    key: "oldest",
                                    header: t("queues.oldest"),
                                    numeric: true,
                                    sortValue: (r) => r.oldest_pending_seconds,
                                    cell: (r) =>
                                        r.oldest_pending_seconds === null
                                            ? "—"
                                            : formatDuration(r.oldest_pending_seconds, locale),
                                },
                                {
                                    key: "done",
                                    header: t("queues.doneHour"),
                                    numeric: true,
                                    sortValue: (r) => r.completed_last_hour,
                                    cell: (r) => formatNumber(r.completed_last_hour, locale),
                                },
                                {
                                    key: "failed",
                                    header: t("queues.failedHour"),
                                    numeric: true,
                                    sortValue: (r) => r.failed_last_hour,
                                    cell: (r) =>
                                        r.failed_last_hour > 0 ? (
                                            <LevelPill level="warning">{formatNumber(r.failed_last_hour, locale)}</LevelPill>
                                        ) : (
                                            formatNumber(0, locale)
                                        ),
                                },
                            ]}
                        />
                    ) : (
                        <div className="p-4">
                            <Unavailable reason={queues.reason} />
                        </div>
                    )}
                </Panel>
                <Panel title={t("workers.title")} description={t("workers.hint")}>
                    {queues.available ? (
                        (queues.workers ?? []).length > 0 ? (
                            <ul className="flex flex-col gap-2.5">
                                {(queues.workers ?? []).map((w) => (
                                    <li key={w.worker} className="flex items-center justify-between gap-3 text-sm">
                                        <div className="flex min-w-0 flex-col">
                                            <bdi dir="ltr" className="truncate font-medium">
                                                {w.worker}
                                            </bdi>
                                            <bdi dir="ltr" className="truncate text-muted-foreground text-xs">
                                                {w.queues ?? "—"}
                                            </bdi>
                                        </div>
                                        <LevelPill level={workerLevel(w.last_seen_at, now)}>
                                            {formatRelativeTime(w.last_seen_at, locale, new Date(now))}
                                        </LevelPill>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <InlineEmpty>{queues.driver === "database" ? t("workers.none") : t("workers.sync")}</InlineEmpty>
                        )
                    ) : (
                        <Unavailable reason={queues.reason} />
                    )}
                </Panel>
            </div>

            <Panel title={t("failed.title")} description={t("failed.hint")} flush>
                {data.failed_jobs.available ? (
                    <SortableTable
                        label={t("failed.title")}
                        rows={data.failed_jobs.items ?? []}
                        rowKey={(r) => `${r.queue}:${r.id}`}
                        initialSort={{ key: "at", dir: "desc" }}
                        empty={<InlineEmpty tone="success">{t("failed.none")}</InlineEmpty>}
                        columns={[
                            {
                                key: "at",
                                header: t("failed.at"),
                                sortValue: (r) => r.failed_at,
                                cell: (r) => formatDateTime(r.failed_at, locale),
                            },
                            {
                                key: "queue",
                                header: t("queues.queue"),
                                sortValue: (r) => r.queue,
                                cell: (r) => <bdi dir="ltr">{r.queue}</bdi>,
                            },
                            {
                                key: "job",
                                header: t("failed.job"),
                                sortValue: (r) => r.job,
                                cell: (r) => <bdi dir="ltr">{r.job ?? "—"}</bdi>,
                            },
                            {
                                key: "attempts",
                                header: t("failed.attempts"),
                                numeric: true,
                                sortValue: (r) => r.attempts,
                                cell: (r) => (r.attempts === null ? "—" : formatNumber(r.attempts, locale)),
                            },
                            {
                                key: "error",
                                header: t("failed.error"),
                                cell: (r) => (
                                    <code
                                        dir="ltr"
                                        className="block max-w-[28rem] truncate font-mono text-xs"
                                        title={r.error ?? ""}
                                    >
                                        {r.error ?? "—"}
                                    </code>
                                ),
                            },
                        ]}
                    />
                ) : (
                    <div className="p-4">
                        <Unavailable reason={data.failed_jobs.reason} />
                    </div>
                )}
            </Panel>

            <Panel title={t("schedules.title")} description={t("schedules.hint")} flush>
                {data.schedules.available ? (
                    <SortableTable
                        label={t("schedules.title")}
                        rows={[
                            ...(data.schedules.items ?? []).map((s) => ({
                                id: s.id,
                                kind: "queue" as const,
                                when:
                                    s.cron ??
                                    (s.every_seconds
                                        ? t("schedules.every", { duration: formatDuration(s.every_seconds, locale) })
                                        : "—"),
                                last: s.last_run_at,
                                next: s.next_run_at,
                                ok: s.status === "active",
                                note: t("schedules.runs", { count: formatNumber(s.run_count, locale) }),
                            })),
                            ...(data.cron.available ? (data.cron.items ?? []) : []).map((c) => ({
                                id: c.job,
                                kind: "cron" as const,
                                when: "cron",
                                last: c.last_run_at,
                                next: null,
                                ok: c.ok,
                                note: t("schedules.took", { duration: formatDuration(c.duration_ms / 1000, locale) }),
                            })),
                        ]}
                        rowKey={(r) => `${r.kind}:${r.id}`}
                        initialSort={{ key: "id", dir: "asc" }}
                        columns={[
                            {
                                key: "id",
                                header: t("schedules.name"),
                                sortValue: (r) => r.id,
                                cell: (r) => <bdi dir="ltr">{r.id}</bdi>,
                            },
                            {
                                key: "when",
                                header: t("schedules.when"),
                                cell: (r) => (
                                    <bdi dir="ltr" className="font-mono text-xs">
                                        {r.when}
                                    </bdi>
                                ),
                            },
                            {
                                key: "last",
                                header: t("schedules.last"),
                                sortValue: (r) => r.last,
                                cell: (r) => (r.last ? formatRelativeTime(r.last, locale) : t("db.never")),
                            },
                            {
                                key: "next",
                                header: t("schedules.next"),
                                sortValue: (r) => r.next,
                                cell: (r) => (r.next ? formatDateTime(r.next, locale) : "—"),
                            },
                            {
                                key: "status",
                                header: t("schedules.status"),
                                cell: (r) => <LevelPill level={r.ok ? "ok" : "warning"}>{r.note}</LevelPill>,
                            },
                        ]}
                    />
                ) : (
                    <div className="p-4">
                        <Unavailable reason={data.schedules.reason} />
                    </div>
                )}
            </Panel>
        </div>
    );
}
