"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { bandFor } from "#/components/charts/severity";
import { InlineEmpty, Panel, SectionHeader } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, CheckCircle2, Gauge, Inbox, TriangleAlert, Users } from "#/icons";
import { useInfraOverview, useInfraQueues, useInfraSeries } from "#/lib/queries";
import type { InfraCheck, InfraLevel, InfraQueuesDetail } from "#/lib/types";
import { cn } from "#/lib/utils";

import { InfraChart, pickSeries } from "./InfraChart";
import { CopyButton, Figure, Mono, TableSkeleton, Unavailable, useInfraFormat, useInfraLive } from "./primitives";
import { type Column, LevelPill, SortableTable } from "./shared";
import { type WorkerReport, workerReport, type WorkerRole } from "./workers";

type Queue = NonNullable<InfraQueuesDetail["queues"]["queues"]>[number];

/**
 * A queue's share of the header's health checks: `queue_depth` names the deepest queue, and
 * `queue_oldest` is the oldest waiting job across queues (so it belongs to the queue holding it).
 */
function depthLevel(checks: InfraCheck[], queue: Queue): InfraLevel {
    return checks.find((c) => c.key === "queue_depth" && c.label === queue.name)?.level ?? "unknown";
}

function ageLevel(checks: InfraCheck[], queue: Queue): InfraLevel {
    const check = checks.find((c) => c.key === "queue_oldest");
    return check && check.value !== null && queue.oldest_pending_seconds === check.value ? check.level : "unknown";
}

function alertOf(level: InfraLevel): "default" | "warning" | "danger" {
    if (level === "critical") return "danger";
    if (level === "warning") return "warning";
    return "default";
}

/** The queue table: the primary element of the tab. Healthy zeros recede; backlog, age and failures stand out. */
function QueuesPanel({ data, report, checks }: { data: InfraQueuesDetail; report: WorkerReport; checks: InfraCheck[] }) {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const { queues } = data;
    const consumed = queues.driver === "database";
    const rows = queues.queues ?? [];
    const waiting = rows.reduce((sum, q) => sum + q.pending + q.delayed, 0);
    const failed = rows.reduce((sum, q) => sum + q.failed_last_hour, 0);

    const columns: Column<Queue>[] = [
        {
            key: "name",
            header: t("queues.queue"),
            className: "min-w-32",
            sortValue: (r) => r.name,
            cell: (r) => <span className="font-medium font-mono text-xs">{r.name}</span>,
        },
        {
            key: "consumers",
            header: t("queues.consumers"),
            numeric: true,
            hint: t("queues.consumersHint"),
            sortValue: (r) => report.consumers.get(r.name) ?? 0,
            cell: (r) => {
                if (!consumed) return <span className="text-faint">—</span>;
                const n = report.consumers.get(r.name) ?? 0;
                return n > 0 ? (
                    <span className="text-muted-foreground">{f.number(n)}</span>
                ) : (
                    <LevelPill level="critical">{t("queues.noConsumer")}</LevelPill>
                );
            },
        },
        {
            key: "pending",
            header: t("queues.pending"),
            numeric: true,
            sortValue: (r) => r.pending,
            cell: (r) => (
                <Figure value={r.pending} alert={alertOf(depthLevel(checks, r))}>
                    {f.number(r.pending)}
                </Figure>
            ),
        },
        {
            key: "active",
            header: t("queues.active"),
            numeric: true,
            sortValue: (r) => r.active,
            cell: (r) => <Figure value={r.active}>{f.number(r.active)}</Figure>,
        },
        {
            key: "delayed",
            header: t("queues.delayed"),
            numeric: true,
            hint: t("queues.delayedHint"),
            sortValue: (r) => r.delayed,
            cell: (r) => <Figure value={r.delayed}>{f.number(r.delayed)}</Figure>,
        },
        {
            key: "oldest",
            header: t("queues.oldest"),
            numeric: true,
            sortValue: (r) => r.oldest_pending_seconds,
            cell: (r) =>
                r.oldest_pending_seconds === null ? (
                    <span className="text-faint">—</span>
                ) : (
                    <Figure value={r.oldest_pending_seconds} alert={alertOf(ageLevel(checks, r))}>
                        {f.duration(r.oldest_pending_seconds)}
                    </Figure>
                ),
        },
        {
            key: "done",
            header: t("queues.doneHour"),
            numeric: true,
            sortValue: (r) => r.completed_last_hour,
            cell: (r) => (
                <span className={r.completed_last_hour === 0 ? "text-faint" : undefined}>{f.number(r.completed_last_hour)}</span>
            ),
        },
        {
            key: "failed",
            header: t("queues.failedHour"),
            numeric: true,
            sortValue: (r) => r.failed_last_hour,
            cell: (r) => (
                <Figure value={r.failed_last_hour} alert="danger">
                    {f.number(r.failed_last_hour)}
                </Figure>
            ),
        },
        {
            key: "retained",
            header: t("queues.failedRetained"),
            numeric: true,
            hint: t("queues.failedRetainedHint"),
            sortValue: (r) => r.failed_retained,
            cell: (r) => (
                <Figure value={r.failed_retained} alert="warning">
                    {f.number(r.failed_retained)}
                </Figure>
            ),
        },
    ];

    return (
        <Panel
            title={t("queues.title")}
            description={t("queues.hint")}
            flush
            action={
                queues.available ? (
                    <span className="text-muted-foreground text-xs tabular-nums">
                        {t("queues.summary", { waiting: f.number(waiting), failed: f.number(failed) })}
                    </span>
                ) : undefined
            }
        >
            {queues.available ? (
                <SortableTable
                    label={t("queues.title")}
                    rows={rows}
                    rowKey={(r) => r.name}
                    initialSort={{ key: "name", dir: "asc" }}
                    pin={(r) => (consumed && (report.consumers.get(r.name) ?? 0) === 0 ? 0 : 1)}
                    empty={<InlineEmpty>{t("queues.empty")}</InlineEmpty>}
                    columns={columns}
                />
            ) : (
                <div className="p-4">
                    <Unavailable reason={queues.reason} />
                </div>
            )}
        </Panel>
    );
}

/** One role (a `--queue=` set): its queues, live count, newest heartbeat and live worker ids. */
function RoleRow({ role, now }: { role: WorkerRole; now: number }) {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    return (
        <li
            className={cn(
                "grid grid-cols-1 gap-x-6 gap-y-1.5 px-4 py-3 md:grid-cols-[minmax(0,16rem)_8rem_minmax(0,1fr)] md:items-center",
                role.level === "critical" && "bg-danger-subtle",
            )}
        >
            <div className="flex min-w-0 flex-wrap items-center gap-1">
                {role.queues.map((q) => (
                    <span key={q} className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs">
                        {q}
                    </span>
                ))}
            </div>
            <div>
                {role.problem === "noLiveWorker" ? (
                    <LevelPill level="critical">{t("workers.noneLive")}</LevelPill>
                ) : role.problem === "lostWorkers" ? (
                    <LevelPill level="warning">{t("workers.lost", { count: role.live.length })}</LevelPill>
                ) : (
                    <LevelPill level="ok">{t("workers.live", { count: role.live.length })}</LevelPill>
                )}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
                <span className="tabular-nums">{t("workers.lastBeat", { age: f.ago(role.lastSeenAt, now) })}</span>
                {role.live.map((w) => (
                    <span key={w.worker} className="inline-flex items-center gap-0.5">
                        <Mono className="text-foreground" title={t("workers.idHint")}>
                            {w.worker}
                        </Mono>
                        <CopyButton value={w.worker} what={t("copy.workerId")} />
                    </span>
                ))}
            </div>
        </li>
    );
}

/**
 * Live workers grouped by role. Stopped workers (earlier deploys and restarts) are history, folded
 * into one muted line; only a role without a live worker, or one losing workers, is flagged.
 */
function WorkersPanel({ data, report, now }: { data: InfraQueuesDetail; report: WorkerReport; now: number }) {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const { queues } = data;
    const problems = report.roles.filter((r) => r.level !== "ok").length;
    const oldest = report.stopped.at(-1);
    const newest = report.stopped[0];

    let body;
    if (!queues.available) body = <Unavailable reason={queues.reason} className="m-4" />;
    else if (queues.driver !== "database") body = <InlineEmpty className="m-4">{t("workers.sync")}</InlineEmpty>;
    else if (report.roles.length === 0)
        body = (
            <InlineEmpty icon={TriangleAlert} className="m-4">
                {t("workers.none")}
            </InlineEmpty>
        );
    else
        body = (
            <>
                <ul className="flex flex-col divide-y divide-border-subtle">
                    {report.roles.map((role) => (
                        <RoleRow key={role.key} role={role} now={now} />
                    ))}
                </ul>
                {report.stopped.length > 0 && newest && oldest ? (
                    <details className="group border-border-subtle border-t text-muted-foreground text-xs">
                        <summary className="cursor-pointer select-none px-4 py-2.5 hover:text-foreground">
                            {t("workers.stopped", {
                                count: report.stopped.length,
                                newest: f.ago(newest.last_seen_at, now),
                                oldest: f.ago(oldest.last_seen_at, now),
                            })}
                        </summary>
                        <ul className="grid gap-x-6 gap-y-1 px-4 pb-3 sm:grid-cols-2 xl:grid-cols-3">
                            {report.stopped.map((w) => (
                                <li key={w.worker} className="flex min-w-0 items-center justify-between gap-3">
                                    <span className="flex min-w-0 items-center gap-2">
                                        <Mono>{w.worker}</Mono>
                                        <span className="truncate font-mono text-faint">{w.queues ?? "default"}</span>
                                    </span>
                                    <span className="shrink-0 tabular-nums">{f.ago(w.last_seen_at, now)}</span>
                                </li>
                            ))}
                        </ul>
                    </details>
                ) : null}
            </>
        );

    return (
        <Panel
            title={t("workers.title")}
            description={t("workers.hint")}
            flush
            action={
                queues.available && queues.driver === "database" ? (
                    <LevelPill level={problems > 0 ? "critical" : report.liveCount > 0 ? "ok" : "unknown"}>
                        {t("workers.liveTotal", { count: report.liveCount })}
                    </LevelPill>
                ) : undefined
            }
        >
            {body}
        </Panel>
    );
}

/** Redis vitals: the store behind queues, cache and rate limits. */
function RedisSection({ data }: { data: InfraQueuesDetail }) {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const { redis } = data;
    if (!redis.available) {
        return (
            <Panel title={t("redis.title")}>
                <Unavailable reason={redis.reason} />
            </Panel>
        );
    }
    const keys = (redis.keyspace ?? []).reduce((sum, db) => sum + db.keys, 0);
    return (
        <section className="flex flex-col gap-3">
            <SectionHeader title={t("redis.title")} description={t("redis.version", { version: redis.version ?? "—" })} />
            <StatGrid>
                <StatTile
                    label={t("redis.memory")}
                    icon={Gauge}
                    value={f.bytes(redis.used_memory_bytes ?? 0)}
                    sub={
                        redis.max_memory_bytes
                            ? t("redis.ofMax", {
                                  max: f.bytes(redis.max_memory_bytes),
                                  ratio: f.percent((redis.used_memory_bytes ?? 0) / redis.max_memory_bytes),
                              })
                            : t("tile.noMax")
                    }
                />
                <StatTile
                    label={t("redis.policy")}
                    icon={Gauge}
                    value={<span className="font-mono text-base">{redis.eviction_policy}</span>}
                    sub={t("redis.evicted", { count: f.number(redis.evicted_keys ?? 0) })}
                />
                <StatTile
                    label={t("redis.keys")}
                    icon={Inbox}
                    value={f.count(keys)}
                    sub={(redis.keyspace ?? []).map((db) => `${db.db}: ${f.number(db.keys)}`).join(" · ") || "—"}
                />
                <StatTile
                    label={t("redis.hitRate")}
                    icon={Activity}
                    value={f.percent(redis.hit_ratio, 1)}
                    sub={t("redis.sinceStart", { uptime: f.duration(redis.uptime_seconds) })}
                />
                <StatTile
                    label={t("redis.clients")}
                    icon={Users}
                    value={f.count(redis.connected_clients ?? 0)}
                    sub={t("redis.blocked", { count: f.number(redis.blocked_clients ?? 0) })}
                />
                <StatTile
                    label={t("redis.ops")}
                    icon={Activity}
                    value={f.decimal(redis.ops_per_sec ?? 0, 0)}
                    sub={t("redis.opsHint")}
                />
            </StatGrid>
        </section>
    );
}

/** Failed jobs: the latest 20, newest first, error on one line with the full text on hover. */
function FailedPanel({ data }: { data: InfraQueuesDetail }) {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const failed = data.failed_jobs;
    return (
        <Panel title={t("failed.title")} description={t("failed.hint")} flush>
            {failed.available ? (
                <SortableTable
                    label={t("failed.title")}
                    rows={failed.items ?? []}
                    rowKey={(r) => `${r.queue}:${r.id}`}
                    initialSort={{ key: "at", dir: "desc" }}
                    empty={
                        <InlineEmpty icon={CheckCircle2} tone="success">
                            {t("failed.none")}
                        </InlineEmpty>
                    }
                    columns={[
                        {
                            key: "at",
                            header: t("failed.at"),
                            sortValue: (r) => r.failed_at,
                            cell: (r) => <span title={f.dateTime(r.failed_at)}>{f.dateTime(r.failed_at)}</span>,
                        },
                        {
                            key: "queue",
                            header: t("queues.queue"),
                            sortValue: (r) => r.queue,
                            cell: (r) => <span className="font-mono text-xs">{r.queue}</span>,
                        },
                        {
                            key: "job",
                            header: t("failed.job"),
                            sortValue: (r) => r.job,
                            cell: (r) => <Mono className="max-w-56">{r.job ?? "—"}</Mono>,
                        },
                        {
                            key: "attempts",
                            header: t("failed.attempts"),
                            numeric: true,
                            sortValue: (r) => r.attempts,
                            cell: (r) => f.number(r.attempts),
                        },
                        {
                            key: "error",
                            header: t("failed.error"),
                            className: "w-full",
                            cell: (r) => (
                                <Mono className="max-w-[36rem] text-danger" title={r.error ?? ""}>
                                    {r.error ?? "—"}
                                </Mono>
                            ),
                        },
                    ]}
                />
            ) : (
                <div className="p-4">
                    <Unavailable reason={failed.reason} />
                </div>
            )}
        </Panel>
    );
}

/** Queue schedules and cron commands in one list. */
function SchedulesPanel({ data, now }: { data: InfraQueuesDetail; now: number }) {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const rows = [
        ...(data.schedules.available ? (data.schedules.items ?? []) : []).map((s) => ({
            id: s.id,
            kind: "queue" as const,
            when: s.cron ?? (s.every_seconds ? t("schedules.every", { duration: f.duration(s.every_seconds) }) : "—"),
            last: s.last_run_at,
            next: s.next_run_at,
            ok: s.status === "active",
            note: t("schedules.runs", { count: s.run_count }),
        })),
        ...(data.cron.available ? (data.cron.items ?? []) : []).map((c) => ({
            id: c.job,
            kind: "cron" as const,
            when: "cron",
            last: c.last_run_at,
            next: null,
            ok: c.ok,
            note: t("schedules.took", { duration: f.ms(c.duration_ms) }),
        })),
    ];
    return (
        <Panel title={t("schedules.title")} description={t("schedules.hint")} flush>
            {data.schedules.available ? (
                <SortableTable
                    label={t("schedules.title")}
                    rows={rows}
                    rowKey={(r) => `${r.kind}:${r.id}`}
                    initialSort={{ key: "id", dir: "asc" }}
                    pin={(r) => (r.ok ? 1 : 0)}
                    columns={[
                        {
                            key: "id",
                            header: t("schedules.name"),
                            sortValue: (r) => r.id,
                            cell: (r) => <span className="font-mono text-xs">{r.id}</span>,
                        },
                        {
                            key: "when",
                            header: t("schedules.when"),
                            cell: (r) => <span className="font-mono text-muted-foreground text-xs">{r.when}</span>,
                        },
                        {
                            key: "last",
                            header: t("schedules.last"),
                            sortValue: (r) => r.last,
                            cell: (r) =>
                                r.last ? (
                                    <span title={f.dateTime(r.last)}>{f.ago(r.last, now)}</span>
                                ) : (
                                    <span className="text-faint">{t("db.never")}</span>
                                ),
                        },
                        {
                            key: "next",
                            header: t("schedules.next"),
                            sortValue: (r) => r.next,
                            cell: (r) => (r.next ? f.dateTime(r.next) : <span className="text-faint">—</span>),
                        },
                        {
                            key: "status",
                            header: t("schedules.status"),
                            sortValue: (r) => (r.ok ? 1 : 0),
                            cell: (r) => (
                                <span className="inline-flex items-center gap-2">
                                    <LevelPill level={r.ok ? "ok" : "warning"}>
                                        {r.ok ? t("schedules.ok") : t("schedules.notOk")}
                                    </LevelPill>
                                    <span className="text-muted-foreground text-xs">{r.note}</span>
                                </span>
                            ),
                        },
                    ]}
                />
            ) : (
                <div className="p-4">
                    <Unavailable reason={data.schedules.reason} />
                </div>
            )}
        </Panel>
    );
}

/**
 * Redis & Queues. The queue table leads at full width (with how many live workers consume each
 * queue), then workers grouped by role, failed jobs, queue depth (one small plot per queue), Redis
 * vitals with its memory chart, and the schedules.
 */
export function QueuesTab() {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const { paused, range } = useInfraLive();
    const query = useInfraQueues(paused);
    /** Same cached snapshot the header reads: per-queue depth / age levels come from the API's thresholds. */
    const overview = useInfraOverview(paused);
    const series = useInfraSeries("queues", range, paused);
    const data = query.data;
    const now = data ? Date.parse(data.generated_at) : 0;
    const report = useMemo(() => workerReport(data?.queues.workers ?? [], now), [data, now]);
    const checks = overview.data?.status.checks ?? [];

    if (!data) {
        return (
            <div className="flex flex-col gap-5">
                <Panel title={t("queues.title")} flush>
                    <TableSkeleton rows={5} />
                </Panel>
                <Skeleton className="h-32 w-full rounded-lg" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-5">
            <QueuesPanel data={data} report={report} checks={checks} />
            <WorkersPanel data={data} report={report} now={now} />
            <FailedPanel data={data} />
            <InfraChart
                title={t("chart.queueDepth")}
                series={pickSeries(series.data?.series, "queue.depth", "queue")}
                range={range}
                format={(v) => f.decimal(v, 0)}
                loading={series.isLoading}
                band={bandFor(series.data?.thresholds, "queue.depth")}
            />
            <RedisSection data={data} />
            <InfraChart
                title={t("chart.redisMemory")}
                series={pickSeries(series.data?.series, "redis.used_bytes", undefined, t("chart.redisMemory"))}
                range={range}
                format={(v) => f.bytes(v)}
                loading={series.isLoading}
            />
            <SchedulesPanel data={data} now={now} />
        </div>
    );
}
