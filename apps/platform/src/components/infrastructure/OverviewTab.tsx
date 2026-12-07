"use client";

import { useTranslations } from "next-intl";

import { bandFor } from "#/components/charts/severity";
import { Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, Archive, Boxes, Cpu, Database, Gauge, HardDrive, Inbox, MemoryStick, Timer } from "#/icons";
import { useInfraSeries } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { InfraCheck, InfraLevel, InfraOverview } from "#/lib/types";
import { cn } from "#/lib/utils";

import { parseImage, shortDigest } from "./format";
import { IncidentTimeline } from "./IncidentTimeline";
import { InfraChart, pickSeries } from "./InfraChart";
import { Facts, Mono, Unavailable, useInfraFormat, useInfraLive } from "./primitives";
import { LevelPill, SortableTable, UsageBar } from "./shared";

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
    const f = useInfraFormat();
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
                    value={host.available ? f.percent(host.cpu_ratio) : "—"}
                    sub={
                        host.available
                            ? t("tile.load", {
                                  one: f.decimal(host.load?.one, 2),
                                  five: f.decimal(host.load?.five, 2),
                                  fifteen: f.decimal(host.load?.fifteen, 2),
                              })
                            : t("unavailable")
                    }
                    tone={toneOf(checkOf(checks, "cpu")?.level)}
                    empty={!host.available}
                />
                <StatTile
                    label={t("tile.memory")}
                    icon={MemoryStick}
                    value={host.available ? f.percent(host.memory?.used_ratio) : "—"}
                    sub={
                        host.available && host.memory
                            ? t("tile.ofTotal", {
                                  used: f.bytes(host.memory.used_bytes),
                                  total: f.bytes(host.memory.total_bytes),
                              })
                            : t("unavailable")
                    }
                    tone={toneOf(checkOf(checks, "memory")?.level)}
                    empty={!host.available}
                />
                <StatTile
                    label={t("tile.disk")}
                    icon={HardDrive}
                    value={worstDisk ? f.percent(worstDisk.used_ratio) : "—"}
                    sub={
                        worstDisk
                            ? t("tile.freeOn", { free: f.bytes(worstDisk.free_bytes), label: worstDisk.label })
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
                                  running: f.number(containers.running ?? 0),
                                  total: f.number(containers.total ?? 0),
                              })
                            : "—"
                    }
                    sub={
                        containers.available
                            ? (containers.problems ?? []).length > 0
                                ? t("tile.problems", { names: (containers.problems ?? []).join(", ") })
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
                    value={postgres.available && postgres.size_bytes != null ? f.bytes(postgres.size_bytes) : "—"}
                    sub={
                        postgres.available && postgres.connections
                            ? t("tile.connections", {
                                  used: f.number(postgres.connections.total),
                                  max: f.number(postgres.max_connections ?? 0),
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
                    value={redis.available ? f.bytes(redis.used_memory_bytes ?? 0) : "—"}
                    sub={
                        redis.available
                            ? redis.max_memory_bytes
                                ? t("tile.ofMax", { max: f.bytes(redis.max_memory_bytes) })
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
                    value={backlog === null ? "—" : f.count(backlog)}
                    sub={oldest && oldest.value ? t("tile.oldest", { age: f.duration(oldest.value) }) : t("tile.noBacklog")}
                    tone={toneOf(oldest?.level)}
                    empty={backlog === null}
                    href={routes.infrastructure.generate(undefined, { tab: "queues" })}
                />
                <StatTile
                    label={t("tile.requests")}
                    icon={Activity}
                    value={t("tile.perSec", { value: f.decimal(reqs.rate_per_sec, 1) })}
                    sub={t("tile.p95", { p95: f.ms(reqs.p95_ms), errors: f.percent(reqs.error_rate, 1) })}
                    tone={toneOf(checkOf(checks, "error_rate")?.level)}
                />
                <StatTile
                    label={t("tile.backup")}
                    icon={Archive}
                    value={
                        backups.available
                            ? backups.last
                                ? t("tile.ago", { age: f.duration((backups.age_hours ?? 0) * 3600) })
                                : t("tile.never")
                            : "—"
                    }
                    sub={
                        backups.available
                            ? backups.last?.size_bytes
                                ? f.bytes(backups.last.size_bytes)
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
                    value={storage.available ? f.bytes(storage.bytes ?? 0) : "—"}
                    sub={storage.available ? t("tile.objects", { count: f.number(storage.objects ?? 0) }) : t("unavailable")}
                    empty={!storage.available}
                    href={routes.infrastructure.generate(undefined, { tab: "storage" })}
                />
                <StatTile
                    label={t("tile.uptime")}
                    icon={Timer}
                    value={host.available ? f.duration(host.uptime_seconds) : "—"}
                    sub={t("tile.apiUptime", { uptime: f.duration(app.uptime_seconds) })}
                    empty={!host.available}
                />
                <StatTile
                    label={t("tile.tps")}
                    icon={Database}
                    value={postgres.available && postgres.tps != null ? f.decimal(postgres.tps, 1) : "—"}
                    sub={
                        postgres.available
                            ? t("tile.cacheHit", { ratio: f.percent(postgres.cache_hit_ratio, 1) })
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
                    format={(v) => f.percent(v)}
                    loading={series.isLoading}
                    yMax={1}
                    band={bandFor(bands, "host.cpu_ratio")}
                />
                <InfraChart
                    title={t("chart.memory")}
                    series={pickSeries(all, "host.mem_ratio", undefined, t("chart.memory"))}
                    range={range}
                    format={(v) => f.percent(v)}
                    loading={series.isLoading}
                    yMax={1}
                    band={bandFor(bands, "host.mem_ratio")}
                />
                <InfraChart
                    title={t("chart.disk")}
                    series={pickSeries(all, "host.disk_ratio", "disk", "disk")}
                    range={range}
                    format={(v) => f.percent(v)}
                    loading={series.isLoading}
                    yMax={1}
                    band={bandFor(bands, "host.disk_ratio")}
                />
                <InfraChart
                    title={t("chart.requests")}
                    series={pickSeries(all, "http.rate", undefined, t("chart.requests"))}
                    range={range}
                    format={(v) => f.decimal(v, 2)}
                    loading={series.isLoading}
                />
                <InfraChart
                    title={t("chart.p95")}
                    series={pickSeries(all, "http.p95_ms", undefined, t("chart.p95"))}
                    range={range}
                    format={(v) => f.ms(v)}
                    loading={series.isLoading}
                    band={bandFor(bands, "http.p95_ms")}
                />
                <InfraChart
                    title={t("chart.errorRate")}
                    series={pickSeries(all, "http.error_rate", undefined, t("chart.errorRate"))}
                    range={range}
                    format={(v) => f.percent(v, 1)}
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
                                        <div className="flex items-baseline justify-between gap-3 text-sm">
                                            <span className="flex min-w-0 items-baseline gap-2">
                                                <span className="font-medium">{disk.label}</span>
                                                <Mono className="text-muted-foreground">{disk.path}</Mono>
                                            </span>
                                            <span className="shrink-0 text-xs tabular-nums">
                                                <span
                                                    className={cn(
                                                        "font-medium",
                                                        level === "critical" && "text-danger",
                                                        level === "warning" && "text-warning",
                                                    )}
                                                >
                                                    {f.percent(disk.used_ratio)}
                                                </span>
                                                <span className="text-muted-foreground">
                                                    {" · "}
                                                    {t("disks.usage", {
                                                        used: f.bytes(disk.used_bytes),
                                                        total: f.bytes(disk.total_bytes),
                                                        free: f.bytes(disk.free_bytes),
                                                    })}
                                                </span>
                                            </span>
                                        </div>
                                        <UsageBar ratio={disk.used_ratio} level={level === "unknown" ? "ok" : level} />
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
                                { label: t("app.version"), value: <Mono className="text-sm">{app.version ?? "—"}</Mono> },
                                { label: t("app.node"), value: <Mono className="text-sm">{app.node_version}</Mono> },
                                { label: t("app.environment"), value: app.environment },
                                { label: t("app.memory"), value: f.bytes(app.rss_bytes) },
                                { label: t("app.generated"), value: f.dateTime(data.generated_at) },
                            ]}
                        />
                    </div>
                </Panel>
            </div>

            {app.images && app.images.length > 0 ? (
                <Panel title={t("app.images")} description={t("app.imagesHint")} flush>
                    <SortableTable
                        label={t("app.images")}
                        rows={app.images}
                        rowKey={(r) => r.service}
                        initialSort={{ key: "service", dir: "asc" }}
                        pin={(r) => (r.state === "running" ? 1 : 0)}
                        columns={[
                            {
                                key: "service",
                                header: t("app.service"),
                                sortValue: (r) => r.service,
                                cell: (r) => <span className="font-medium">{r.service}</span>,
                            },
                            {
                                key: "image",
                                header: t("app.image"),
                                sortValue: (r) => r.image,
                                cell: (r) => {
                                    const ref = parseImage(r.image, r.tag);
                                    return (
                                        <Mono title={ref.full} className="max-w-80">
                                            {ref.digest ? shortDigest(ref.digest) : ref.name}
                                            {ref.tag ? <span className="text-muted-foreground">:{ref.tag}</span> : null}
                                        </Mono>
                                    );
                                },
                            },
                            {
                                key: "revision",
                                header: t("app.revision"),
                                sortValue: (r) => r.revision,
                                cell: (r) =>
                                    r.revision ? (
                                        <Mono title={r.revision}>{r.revision.slice(0, 12)}</Mono>
                                    ) : (
                                        <span className="text-faint">—</span>
                                    ),
                            },
                            {
                                key: "state",
                                header: t("app.state"),
                                sortValue: (r) => r.state,
                                cell: (r) => <LevelPill level={r.state === "running" ? "ok" : "warning"}>{r.state}</LevelPill>,
                            },
                        ]}
                    />
                </Panel>
            ) : null}
        </div>
    );
}
