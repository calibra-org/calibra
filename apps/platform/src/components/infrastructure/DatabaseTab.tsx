"use client";

import { useTranslations } from "next-intl";

import { bandFor } from "#/components/charts/severity";
import { InlineEmpty, Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, CircleSlash, Database, Gauge, Lock, Timer, TriangleAlert, Users } from "#/icons";
import { useInfraDatabase, useInfraSeries } from "#/lib/queries";

import { InfraChart, pickSeries } from "./InfraChart";
import { CopyButton, Mono, Unavailable, useInfraFormat, useInfraLive } from "./primitives";
import { SortableTable } from "./shared";

/** One line of redacted SQL, the full statement on hover and one click from the clipboard. */
function QueryText({ sql }: { sql: string }) {
    const t = useTranslations("Infra");
    return (
        <span className="flex min-w-0 max-w-[40rem] items-center gap-1">
            <Mono title={sql}>{sql}</Mono>
            <CopyButton value={sql} what={t("copy.query")} className="shrink-0" />
        </span>
    );
}

/** Database: Postgres vitals, size/connections/TPS charts, largest tables, vacuum, slow queries. */
export function DatabaseTab() {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const { paused, range } = useInfraLive();
    const query = useInfraDatabase(paused);
    const series = useInfraSeries("database", range, paused);
    const data = query.data;
    const s = data?.summary;

    if (!data || !s) {
        return (
            <StatGrid>
                {["a", "b", "c", "d", "e", "f"].map((k) => (
                    <Skeleton key={k} className="h-[8.375rem] rounded-lg" />
                ))}
            </StatGrid>
        );
    }
    if (!s.available) return <Unavailable reason={s.reason} />;

    const conn = s.connections;
    const ratio = conn && s.max_connections ? conn.total / s.max_connections : null;

    return (
        <div className="flex flex-col gap-5">
            <StatGrid>
                <StatTile
                    label={t("db.size")}
                    icon={Database}
                    value={s.size_bytes != null ? f.bytes(s.size_bytes) : "—"}
                    sub={t("db.version", { version: s.version ?? "—" })}
                />
                <StatTile
                    label={t("db.connections")}
                    icon={Users}
                    value={conn ? `${f.number(conn.total)} / ${f.number(s.max_connections ?? 0)}` : "—"}
                    sub={
                        conn
                            ? t("db.connectionsSplit", {
                                  active: f.number(conn.active),
                                  idle: f.number(conn.idle),
                                  txn: f.number(conn.idle_in_transaction),
                              })
                            : undefined
                    }
                    tone={ratio !== null && ratio >= 0.9 ? "danger" : ratio !== null && ratio >= 0.8 ? "warning" : "default"}
                />
                <StatTile
                    label={t("db.cacheHit")}
                    icon={Gauge}
                    value={f.percent(s.cache_hit_ratio, 2)}
                    sub={s.stats_reset ? t("db.since", { at: f.dateTime(s.stats_reset) }) : t("db.sinceStart")}
                />
                <StatTile
                    label={t("db.tps")}
                    icon={Activity}
                    value={s.tps != null ? f.decimal(s.tps, 1) : "—"}
                    sub={t("db.tpsHint")}
                    empty={s.tps == null}
                />
                <StatTile
                    label={t("db.locks")}
                    icon={Lock}
                    value={f.count(s.locks_waiting ?? 0)}
                    sub={t("db.deadlocks", { count: f.number(s.deadlocks ?? 0) })}
                    tone={(s.locks_waiting ?? 0) > 0 ? "warning" : "default"}
                />
                <StatTile
                    label={t("db.longRunning")}
                    icon={Timer}
                    value={f.count(s.long_running ?? 0)}
                    sub={t("db.longHint")}
                    tone={(s.long_running ?? 0) > 0 ? "warning" : "default"}
                />
            </StatGrid>

            <div className="grid gap-4 lg:grid-cols-3">
                <InfraChart
                    title={t("chart.dbSize")}
                    series={pickSeries(series.data?.series, "pg.db_bytes", undefined, t("chart.dbSize"))}
                    range={range}
                    format={(v) => f.bytes(v)}
                    loading={series.isLoading}
                />
                <InfraChart
                    title={t("chart.connections")}
                    series={pickSeries(series.data?.series, "pg.connections", undefined, t("chart.connections"))}
                    range={range}
                    format={(v) => f.decimal(v, 0)}
                    loading={series.isLoading}
                    band={bandFor(series.data?.thresholds, "pg.connections")}
                />
                <InfraChart
                    title={t("chart.tps")}
                    series={pickSeries(series.data?.series, "pg.tps", undefined, t("chart.tps"))}
                    range={range}
                    format={(v) => f.decimal(v, 1)}
                    loading={series.isLoading}
                />
            </div>

            <Panel title={t("db.longTitle")} description={t("db.longRedacted")} flush>
                {data.long_queries.available ? (
                    <SortableTable
                        label={t("db.longTitle")}
                        rows={data.long_queries.items ?? []}
                        rowKey={(r) => String(r.pid)}
                        initialSort={{ key: "duration", dir: "desc" }}
                        empty={<InlineEmpty tone="success">{t("db.noLong")}</InlineEmpty>}
                        columns={[
                            {
                                key: "pid",
                                header: "PID",
                                numeric: true,
                                sortValue: (r) => r.pid,
                                cell: (r) => <span className="font-mono text-xs">{r.pid}</span>,
                            },
                            {
                                key: "duration",
                                header: t("db.duration"),
                                numeric: true,
                                sortValue: (r) => r.duration_seconds,
                                cell: (r) => f.duration(r.duration_seconds),
                            },
                            {
                                key: "state",
                                header: t("db.state"),
                                cell: (r) => <span className="font-mono text-xs">{r.wait_event ?? r.state}</span>,
                            },
                            {
                                key: "query",
                                header: t("db.query"),
                                className: "w-full",
                                cell: (r) => <QueryText sql={r.query} />,
                            },
                        ]}
                    />
                ) : (
                    <div className="p-4">
                        <Unavailable reason={data.long_queries.reason} />
                    </div>
                )}
            </Panel>

            <div className="grid gap-4 xl:grid-cols-2">
                <Panel title={t("db.tablesTitle")} description={t("db.tablesHint")} flush>
                    {data.tables.available ? (
                        <SortableTable
                            label={t("db.tablesTitle")}
                            rows={data.tables.items ?? []}
                            rowKey={(r) => r.name}
                            initialSort={{ key: "total", dir: "desc" }}
                            columns={[
                                {
                                    key: "name",
                                    header: t("db.table"),
                                    sortValue: (r) => r.name,
                                    cell: (r) => <span className="font-mono text-xs">{r.name}</span>,
                                },
                                {
                                    key: "total",
                                    header: t("db.total"),
                                    numeric: true,
                                    sortValue: (r) => r.total_bytes,
                                    cell: (r) => f.bytes(r.total_bytes),
                                },
                                {
                                    key: "heap",
                                    header: t("db.heap"),
                                    numeric: true,
                                    sortValue: (r) => r.table_bytes,
                                    cell: (r) => f.bytes(r.table_bytes),
                                },
                                {
                                    key: "index",
                                    header: t("db.indexes"),
                                    numeric: true,
                                    sortValue: (r) => r.index_bytes,
                                    cell: (r) => f.bytes(r.index_bytes),
                                },
                                {
                                    key: "rows",
                                    header: t("db.rows"),
                                    numeric: true,
                                    sortValue: (r) => r.row_estimate,
                                    cell: (r) => f.number(r.row_estimate),
                                },
                            ]}
                        />
                    ) : (
                        <div className="p-4">
                            <Unavailable reason={data.tables.reason} />
                        </div>
                    )}
                </Panel>
                <Panel title={t("db.vacuumTitle")} description={t("db.vacuumHint")} flush>
                    {data.vacuum.available ? (
                        <SortableTable
                            label={t("db.vacuumTitle")}
                            rows={data.vacuum.items ?? []}
                            rowKey={(r) => r.name}
                            initialSort={{ key: "dead", dir: "desc" }}
                            columns={[
                                {
                                    key: "name",
                                    header: t("db.table"),
                                    sortValue: (r) => r.name,
                                    cell: (r) => <span className="font-mono text-xs">{r.name}</span>,
                                },
                                {
                                    key: "dead",
                                    header: t("db.dead"),
                                    numeric: true,
                                    sortValue: (r) => r.dead_tuples,
                                    cell: (r) => f.number(r.dead_tuples),
                                },
                                {
                                    key: "ratio",
                                    header: t("db.deadRatio"),
                                    numeric: true,
                                    sortValue: (r) => r.dead_ratio,
                                    cell: (r) => f.percent(r.dead_ratio),
                                },
                                {
                                    key: "vacuum",
                                    header: t("db.lastAutovacuum"),
                                    sortValue: (r) => r.last_autovacuum,
                                    cell: (r) => (r.last_autovacuum ? f.relative(r.last_autovacuum) : t("db.never")),
                                },
                            ]}
                        />
                    ) : (
                        <div className="p-4">
                            <Unavailable reason={data.vacuum.reason} />
                        </div>
                    )}
                </Panel>
            </div>

            <Panel title={t("db.statementsTitle")} description={t("db.statementsHint")} flush>
                {data.statements.status === "ok" ? (
                    <SortableTable
                        label={t("db.statementsTitle")}
                        rows={data.statements.items}
                        rowKey={(r) => r.query}
                        initialSort={{ key: "total", dir: "desc" }}
                        columns={[
                            {
                                key: "total",
                                header: t("db.totalTime"),
                                numeric: true,
                                sortValue: (r) => r.total_ms,
                                cell: (r) => f.duration(r.total_ms / 1000),
                            },
                            {
                                key: "calls",
                                header: t("db.calls"),
                                numeric: true,
                                sortValue: (r) => r.calls,
                                cell: (r) => f.number(r.calls),
                            },
                            {
                                key: "mean",
                                header: t("db.mean"),
                                numeric: true,
                                sortValue: (r) => r.mean_ms,
                                cell: (r) => f.ms(r.mean_ms),
                            },
                            {
                                key: "query",
                                header: t("db.query"),
                                className: "w-full",
                                cell: (r) => <QueryText sql={r.query} />,
                            },
                        ]}
                    />
                ) : (
                    <div className="p-4">
                        <InlineEmpty icon={data.statements.status === "error" ? TriangleAlert : CircleSlash}>
                            {t(`db.statements_${data.statements.status}`)}
                        </InlineEmpty>
                    </div>
                )}
            </Panel>
        </div>
    );
}
