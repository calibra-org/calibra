"use client";

import { useLocale, useTranslations } from "next-intl";

import { bandFor } from "#/components/charts/severity";
import { Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, Archive, Boxes, Cpu, Database, Gauge, HardDrive, Inbox, MemoryStick, Timer } from "#/icons";
import { formatBytes, formatCount, formatDateTime, formatNumber } from "#/lib/format";
import { useInfraSeries } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { InfraCheck, InfraLevel, InfraOverview } from "#/lib/types";

import { formatDecimal, formatDuration, formatMs, formatPercent } from "./format";
import { IncidentTimeline } from "./IncidentTimeline";
import { InfraChart, pickSeries } from "./InfraChart";
import { Facts, LevelPill, SortableTable, Unavailable, UsageBar, useInfraLive } from "./primitives";

type Tone = "default" | "warning" | "danger";

function toneOf(level: InfraLevel | undefined): Tone {
    if (level === "critical") return "danger";
    if (level === "warning") return "warning";
    return "default";
}

function checkOf(checks: InfraCheck[], key: InfraCheck["key"], label?: string): InfraCheck | undefined {
    return checks.find((c) => c.key === key && (label === undefined || c.label === label));
}

/** Overview: KPI tiles from the one snapshot, host disks, build info and the headline charts. */
export function OverviewTab({ data }: { data: InfraOverview | undefined }) {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const { paused, range } = useInfraLive();
    const series = useInfraSeries("overview", range, paused);

    if (!data) {
        return (
            <StatGrid>
                {["a", "b", "c", "d", "e", "f"].map((k) => (
                    <Skeleton key={k} className="h-[8.375rem] rounded-lg" />
                ))}
            </StatGrid>
        );
    }

    const checks = data.status.checks;
    const { host, postgres, redis, queues, backups, storage, containers, app } = data;
    const worstDisk = host.available ? [...(host.disks ?? [])].sort((a, b) => b.used_ratio - a.used_ratio)[0] : undefined;
    const backlog = queues.available ? (queues.queues ?? []).reduce((sum, q) => sum + q.pending + q.delayed + q.active, 0) : null;
    const oldest = checkOf(checks, "queue_oldest");
    const reqs = app.requests;
    const all = series.data?.series;
    const bands = series.data?.thresholds;

    return (
        <div className="flex flex-col gap-5">
            <StatGrid>
                <StatTile
                    label={t("tile.cpu")}
                    icon={Cpu}
                    value={host.available ? formatPercent(host.cpu_ratio, locale) : "—"}
                    sub={
                        host.available
                            ? t("tile.load", {
                                  one: formatDecimal(host.load?.one, locale, 2),
                                  five: formatDecimal(host.load?.five, locale, 2),
                                  fifteen: formatDecimal(host.load?.fifteen, locale, 2),
                              })
                            : t("unavailable")
                    }
                    tone={toneOf(checkOf(checks, "cpu")?.level)}
                    empty={!host.available}
                />
                <StatTile
                    label={t("tile.memory")}
                    icon={MemoryStick}
                    value={host.available ? formatPercent(host.memory?.used_ratio, locale) : "—"}
                    sub={
                        host.available && host.memory
                            ? t("tile.ofTotal", {
                                  used: formatBytes(host.memory.used_bytes, locale),
                                  total: formatBytes(host.memory.total_bytes, locale),
                              })
                            : t("unavailable")
                    }
                    tone={toneOf(checkOf(checks, "memory")?.level)}
                    empty={!host.available}
                />
                <StatTile
                    label={t("tile.disk")}
                    icon={HardDrive}
                    value={worstDisk ? formatPercent(worstDisk.used_ratio, locale) : "—"}
                    sub={
                        worstDisk
                            ? t("tile.freeOn", { free: formatBytes(worstDisk.free_bytes, locale), label: worstDisk.label })
                            : t("unavailable")
                    }
                    tone={toneOf(worstDisk ? checkOf(checks, "disk", worstDisk.label)?.level : undefined)}
                    empty={!worstDisk}
                />
                <StatTile
                    label={t("tile.containers")}
                    icon={Boxes}
                    value={
                        containers.available
                            ? t("tile.running", {
                                  running: formatNumber(containers.running ?? 0, locale),
                                  total: formatNumber(containers.total ?? 0, locale),
                              })
                            : "—"
                    }
                    sub={
                        containers.available
                            ? (containers.problems ?? []).length > 0
                                ? t("tile.problems", { names: (containers.problems ?? []).join("، ") })
                                : t("tile.allHealthy")
                            : t(`reason.${containers.reason ?? "error"}`)
                    }
                    tone={toneOf(checkOf(checks, "containers")?.level)}
                    empty={!containers.available}
                    href={routes.infrastructure.generate(undefined, { tab: "containers" })}
                />
                <StatTile
                    label={t("tile.dbSize")}
                    icon={Database}
                    value={postgres.available && postgres.size_bytes != null ? formatBytes(postgres.size_bytes, locale) : "—"}
                    sub={
                        postgres.available && postgres.connections
                            ? t("tile.connections", {
                                  used: formatNumber(postgres.connections.total, locale),
                                  max: formatNumber(postgres.max_connections ?? 0, locale),
                              })
                            : t("unavailable")
                    }
                    tone={toneOf(checkOf(checks, "db_connections")?.level)}
                    empty={!postgres.available}
                    href={routes.infrastructure.generate(undefined, { tab: "database" })}
                />
                <StatTile
                    label={t("tile.redis")}
                    icon={Gauge}
                    value={redis.available ? formatBytes(redis.used_memory_bytes ?? 0, locale) : "—"}
                    sub={
                        redis.available
                            ? redis.max_memory_bytes
                                ? t("tile.ofMax", { max: formatBytes(redis.max_memory_bytes, locale) })
                                : t("tile.noMax")
                            : t(`reason.${redis.reason ?? "error"}`)
                    }
                    tone={toneOf(checkOf(checks, "redis_memory")?.level)}
                    empty={!redis.available}
                    href={routes.infrastructure.generate(undefined, { tab: "queues" })}
                />
                <StatTile
                    label={t("tile.backlog")}
                    icon={Inbox}
                    value={backlog === null ? "—" : formatCount(backlog, locale)}
                    sub={
                        oldest && oldest.value
                            ? t("tile.oldest", { age: formatDuration(oldest.value, locale) })
                            : t("tile.noBacklog")
                    }
                    tone={toneOf(oldest?.level)}
                    empty={backlog === null}
                    href={routes.infrastructure.generate(undefined, { tab: "queues" })}
                />
                <StatTile
                    label={t("tile.requests")}
                    icon={Activity}
                    value={t("tile.perSec", { value: formatDecimal(reqs.rate_per_sec, locale, 1) })}
                    sub={t("tile.p95", { p95: formatMs(reqs.p95_ms, locale), errors: formatPercent(reqs.error_rate, locale, 1) })}
                    tone={toneOf(checkOf(checks, "error_rate")?.level)}
                />
                <StatTile
                    label={t("tile.backup")}
                    icon={Archive}
                    value={
                        backups.available
                            ? backups.last
                                ? t("tile.ago", { age: formatDuration((backups.age_hours ?? 0) * 3600, locale) })
                                : t("tile.never")
                            : "—"
                    }
                    sub={
                        backups.available
                            ? backups.last?.size_bytes
                                ? formatBytes(backups.last.size_bytes, locale)
                                : t("tile.noBackup")
                            : t(`reason.${backups.reason ?? "error"}`)
                    }
                    tone={toneOf(checkOf(checks, "backup_age")?.level)}
                    empty={!backups.available}
                    href={routes.infrastructure.generate(undefined, { tab: "storage" })}
                />
                <StatTile
                    label={t("tile.media")}
                    icon={HardDrive}
                    value={storage.available ? formatBytes(storage.bytes ?? 0, locale) : "—"}
                    sub={
                        storage.available
                            ? t("tile.objects", { count: formatNumber(storage.objects ?? 0, locale) })
                            : t("unavailable")
                    }
                    empty={!storage.available}
                    href={routes.infrastructure.generate(undefined, { tab: "storage" })}
                />
                <StatTile
                    label={t("tile.uptime")}
                    icon={Timer}
                    value={host.available ? formatDuration(host.uptime_seconds, locale) : "—"}
                    sub={t("tile.apiUptime", { uptime: formatDuration(app.uptime_seconds, locale) })}
                    empty={!host.available}
                />
                <StatTile
                    label={t("tile.tps")}
                    icon={Database}
                    value={postgres.available && postgres.tps != null ? formatDecimal(postgres.tps, locale, 1) : "—"}
                    sub={
                        postgres.available
                            ? t("tile.cacheHit", { ratio: formatPercent(postgres.cache_hit_ratio, locale, 1) })
                            : t("unavailable")
                    }
                    empty={!postgres.available || postgres.tps == null}
                />
            </StatGrid>

            <IncidentTimeline />

            <div className="grid gap-4 lg:grid-cols-2">
                <InfraChart
                    title={t("chart.cpu")}
                    series={pickSeries(all, "host.cpu_ratio", undefined, t("chart.cpu"))}
                    range={range}
                    format={(v) => formatPercent(v, locale)}
                    loading={series.isLoading}
                    yMax={1}
                    band={bandFor(bands, "host.cpu_ratio")}
                />
                <InfraChart
                    title={t("chart.memory")}
                    series={pickSeries(all, "host.mem_ratio", undefined, t("chart.memory"))}
                    range={range}
                    format={(v) => formatPercent(v, locale)}
                    loading={series.isLoading}
                    yMax={1}
                    band={bandFor(bands, "host.mem_ratio")}
                />
                <InfraChart
                    title={t("chart.disk")}
                    series={pickSeries(all, "host.disk_ratio", "disk", "disk")}
                    range={range}
                    format={(v) => formatPercent(v, locale)}
                    loading={series.isLoading}
                    yMax={1}
                    band={bandFor(bands, "host.disk_ratio")}
                />
                <InfraChart
                    title={t("chart.requests")}
                    series={pickSeries(all, "http.rate", undefined, t("chart.requests"))}
                    range={range}
                    format={(v) => formatDecimal(v, locale, 2)}
                    loading={series.isLoading}
                />
                <InfraChart
                    title={t("chart.p95")}
                    series={pickSeries(all, "http.p95_ms", undefined, t("chart.p95"))}
                    range={range}
                    format={(v) => formatMs(v, locale)}
                    loading={series.isLoading}
                    band={bandFor(bands, "http.p95_ms")}
                />
                <InfraChart
                    title={t("chart.errorRate")}
                    series={pickSeries(all, "http.error_rate", undefined, t("chart.errorRate"))}
                    range={range}
                    format={(v) => formatPercent(v, locale, 1)}
                    yFloor={0.05}
                    loading={series.isLoading}
                    band={bandFor(bands, "http.error_rate")}
                />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                <Panel title={t("disks.title")} description={t("disks.hint")}>
                    {host.available ? (
                        <ul className="flex flex-col gap-3">
                            {(host.disks ?? []).map((disk) => {
                                const level = checkOf(checks, "disk", disk.label)?.level ?? "unknown";
                                return (
                                    <li key={disk.path} className="flex flex-col gap-1.5">
                                        <div className="flex items-center justify-between gap-3 text-sm">
                                            <span className="min-w-0 truncate">
                                                <bdi className="font-medium">{disk.label}</bdi>{" "}
                                                <bdi className="text-muted-foreground text-xs" dir="ltr">
                                                    {disk.path}
                                                </bdi>
                                            </span>
                                            <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                                                {t("disks.usage", {
                                                    used: formatBytes(disk.used_bytes, locale),
                                                    total: formatBytes(disk.total_bytes, locale),
                                                    ratio: formatPercent(disk.used_ratio, locale),
                                                })}
                                            </span>
                                        </div>
                                        <UsageBar ratio={disk.used_ratio} level={level} />
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <Unavailable reason={host.reason} />
                    )}
                </Panel>
                <Panel title={t("app.title")}>
                    <div className="flex flex-col gap-4">
                        <Facts
                            items={[
                                { label: t("app.version"), value: <bdi dir="ltr">{app.version ?? "—"}</bdi> },
                                { label: t("app.node"), value: <bdi dir="ltr">{app.node_version}</bdi> },
                                { label: t("app.environment"), value: <bdi dir="ltr">{app.environment}</bdi> },
                                { label: t("app.memory"), value: formatBytes(app.rss_bytes, locale) },
                                { label: t("app.generated"), value: formatDateTime(data.generated_at, locale) },
                            ]}
                        />
                        {app.images && app.images.length > 0 ? (
                            <SortableTable
                                label={t("app.images")}
                                rows={app.images}
                                rowKey={(r) => r.service}
                                columns={[
                                    { key: "service", header: t("app.service"), cell: (r) => <bdi dir="ltr">{r.service}</bdi> },
                                    {
                                        key: "tag",
                                        header: t("app.tag"),
                                        cell: (r) => (
                                            <bdi dir="ltr" className="font-mono text-xs">
                                                {(r.revision ?? r.tag ?? "—").slice(0, 12)}
                                            </bdi>
                                        ),
                                    },
                                    {
                                        key: "state",
                                        header: t("app.state"),
                                        cell: (r) => (
                                            <LevelPill level={r.state === "running" ? "ok" : "warning"}>{r.state}</LevelPill>
                                        ),
                                    },
                                ]}
                            />
                        ) : null}
                    </div>
                </Panel>
            </div>
        </div>
    );
}
