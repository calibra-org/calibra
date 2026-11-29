"use client";

import { useLocale, useTranslations } from "next-intl";

import { bandFor } from "#/components/charts/severity";
import { InlineEmpty, Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, CircleSlash, Database, Gauge, Lock, Timer, TriangleAlert, Users } from "#/icons";
import { formatBytes, formatCount, formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { useInfraDatabase, useInfraSeries } from "#/lib/queries";

import { formatDecimal, formatDuration, formatPercent } from "./format";
import { InfraChart, pickSeries } from "./InfraChart";
import { SortableTable, Unavailable, useInfraLive } from "./primitives";

function QueryText({ sql }: { sql: string }) {
    return (
        <code dir="ltr" className="block max-w-[32rem] truncate font-mono text-xs" title={sql}>
            {sql}
        </code>
    );
}

/** Database: Postgres vitals, size/connections/TPS charts, largest tables, vacuum, slow queries. */
export function DatabaseTab() {
    const t = useTranslations("Infra");
    const locale = useLocale();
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
                    value={s.size_bytes != null ? formatBytes(s.size_bytes, locale) : "—"}
                    sub={<bdi dir="ltr">Postgres {s.version}</bdi>}
                />
                <StatTile
                    label={t("db.connections")}
                    icon={Users}
                    value={conn ? `${formatNumber(conn.total, locale)} / ${formatNumber(s.max_connections ?? 0, locale)}` : "—"}
                    sub={
                        conn
                            ? t("db.connectionsSplit", {
                                  active: formatNumber(conn.active, locale),
                                  idle: formatNumber(conn.idle, locale),
                                  txn: formatNumber(conn.idle_in_transaction, locale),
                              })
                            : undefined
                    }
                    tone={ratio !== null && ratio >= 0.9 ? "danger" : ratio !== null && ratio >= 0.8 ? "warning" : "default"}
                />
                <StatTile
                    label={t("db.cacheHit")}
                    icon={Gauge}
                    value={formatPercent(s.cache_hit_ratio, locale, 2)}
                    sub={s.stats_reset ? t("db.since", { at: formatDateTime(s.stats_reset, locale) }) : t("db.sinceStart")}
                />
                <StatTile
                    label={t("db.tps")}
                    icon={Activity}
                    value={s.tps != null ? formatDecimal(s.tps, locale, 1) : "—"}
                    sub={t("db.tpsHint")}
                    empty={s.tps == null}
                />
                <StatTile
                    label={t("db.locks")}
                    icon={Lock}
                    value={formatCount(s.locks_waiting ?? 0, locale)}
                    sub={t("db.deadlocks", { count: formatNumber(s.deadlocks ?? 0, locale) })}
                    tone={(s.locks_waiting ?? 0) > 0 ? "warning" : "default"}
                />
                <StatTile
                    label={t("db.longRunning")}
                    icon={Timer}
                    value={formatCount(s.long_running ?? 0, locale)}
                    sub={t("db.longHint")}
                    tone={(s.long_running ?? 0) > 0 ? "warning" : "default"}
                />
            </StatGrid>

            <div className="grid gap-4 lg:grid-cols-3">
                <InfraChart
                    title={t("chart.dbSize")}
                    series={pickSeries(series.data?.series, "pg.db_bytes", undefined, t("chart.dbSize"))}
                    range={range}
                    format={(v) => formatBytes(v, locale)}
                    loading={series.isLoading}
                />
                <InfraChart
                    title={t("chart.connections")}
                    series={pickSeries(series.data?.series, "pg.connections", undefined, t("chart.connections"))}
                    range={range}
                    format={(v) => formatDecimal(v, locale, 0)}
                    loading={series.isLoading}
                    band={bandFor(series.data?.thresholds, "pg.connections")}
                />
                <InfraChart
                    title={t("chart.tps")}
                    series={pickSeries(series.data?.series, "pg.tps", undefined, t("chart.tps"))}
                    range={range}
                    format={(v) => formatDecimal(v, locale, 1)}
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
                                cell: (r) => <bdi dir="ltr">{r.pid}</bdi>,
                            },
                            {
                                key: "duration",
                                header: t("db.duration"),
                                numeric: true,
                                sortValue: (r) => r.duration_seconds,
                                cell: (r) => formatDuration(r.duration_seconds, locale),
                            },
                            { key: "state", header: t("db.state"), cell: (r) => <bdi dir="ltr">{r.wait_event ?? r.state}</bdi> },
                            { key: "query", header: t("db.query"), cell: (r) => <QueryText sql={r.query} /> },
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
                                    cell: (r) => <bdi dir="ltr">{r.name}</bdi>,
                                },
                                {
                                    key: "total",
                                    header: t("db.total"),
                                    numeric: true,
                                    sortValue: (r) => r.total_bytes,
                                    cell: (r) => formatBytes(r.total_bytes, locale),
                                },
                                {
                                    key: "heap",
                                    header: t("db.heap"),
                                    numeric: true,
                                    sortValue: (r) => r.table_bytes,
                                    cell: (r) => formatBytes(r.table_bytes, locale),
                                },
                                {
                                    key: "index",
                                    header: t("db.indexes"),
                                    numeric: true,
                                    sortValue: (r) => r.index_bytes,
                                    cell: (r) => formatBytes(r.index_bytes, locale),
                                },
                                {
                                    key: "rows",
                                    header: t("db.rows"),
                                    numeric: true,
                                    sortValue: (r) => r.row_estimate,
                                    cell: (r) => formatNumber(r.row_estimate, locale),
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
                                    cell: (r) => <bdi dir="ltr">{r.name}</bdi>,
                                },
                                {
                                    key: "dead",
                                    header: t("db.dead"),
                                    numeric: true,
                                    sortValue: (r) => r.dead_tuples,
                                    cell: (r) => formatNumber(r.dead_tuples, locale),
                                },
                                {
                                    key: "ratio",
                                    header: t("db.deadRatio"),
                                    numeric: true,
                                    sortValue: (r) => r.dead_ratio,
                                    cell: (r) => formatPercent(r.dead_ratio, locale),
                                },
                                {
                                    key: "vacuum",
                                    header: t("db.lastAutovacuum"),
                                    sortValue: (r) => r.last_autovacuum,
                                    cell: (r) =>
                                        r.last_autovacuum ? formatRelativeTime(r.last_autovacuum, locale) : t("db.never"),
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
                                cell: (r) => formatDuration(r.total_ms / 1000, locale),
                            },
                            {
                                key: "calls",
                                header: t("db.calls"),
                                numeric: true,
                                sortValue: (r) => r.calls,
                                cell: (r) => formatNumber(r.calls, locale),
                            },
                            {
                                key: "mean",
                                header: t("db.mean"),
                                numeric: true,
                                sortValue: (r) => r.mean_ms,
                                cell: (r) => `${formatDecimal(r.mean_ms, locale, 1)} ms`,
                            },
                            { key: "query", header: t("db.query"), cell: (r) => <QueryText sql={r.query} /> },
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
