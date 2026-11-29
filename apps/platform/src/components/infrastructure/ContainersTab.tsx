"use client";

import { useLocale, useTranslations } from "next-intl";

import { Panel } from "#/components/Panel";
import { Skeleton } from "#/components/ui/skeleton";
import { formatBytes, formatNumber } from "#/lib/format";
import { useInfraContainers, useInfraSeries } from "#/lib/queries";
import type { InfraContainer, InfraLevel } from "#/lib/types";

import { formatDuration, formatPercent } from "./format";
import { InfraChart, pickSeries } from "./InfraChart";
import { LevelPill, SortableTable, Unavailable, useInfraLive } from "./primitives";

function levelOf(c: InfraContainer): InfraLevel {
    if (c.state === "restarting" || c.health === "unhealthy") return "critical";
    if (c.state !== "running") return c.state === "exited" || c.state === "created" ? "unknown" : "warning";
    if (c.health === "starting") return "warning";
    return "ok";
}

/** Containers: every stack container (read-only Docker proxy) + top-5 CPU / memory charts. */
export function ContainersTab() {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const { paused, range } = useInfraLive();
    const query = useInfraContainers(paused);
    const series = useInfraSeries("containers", range, paused);
    const section = query.data?.containers;

    return (
        <div className="flex flex-col gap-5">
            <Panel
                title={t("containers.title")}
                description={
                    query.data?.project ? t("containers.project", { project: query.data.project }) : t("containers.hint")
                }
                flush
            >
                {!section ? (
                    <div className="flex flex-col gap-2 p-4">
                        {["a", "b", "c", "d"].map((k) => (
                            <Skeleton key={k} className="h-8 w-full" />
                        ))}
                    </div>
                ) : section.available ? (
                    <SortableTable
                        label={t("containers.title")}
                        rows={section.items ?? []}
                        rowKey={(r) => r.id}
                        initialSort={{ key: "name", dir: "asc" }}
                        empty={<span className="text-muted-foreground text-sm">{t("containers.empty")}</span>}
                        columns={[
                            {
                                key: "name",
                                header: t("containers.name"),
                                sortValue: (r) => r.service ?? r.name,
                                cell: (r) => (
                                    <div className="flex flex-col">
                                        <bdi dir="ltr" className="font-medium">
                                            {r.service ?? r.name}
                                        </bdi>
                                        <bdi dir="ltr" className="text-muted-foreground text-xs">
                                            {r.name}
                                        </bdi>
                                    </div>
                                ),
                            },
                            {
                                key: "image",
                                header: t("containers.image"),
                                sortValue: (r) => r.image,
                                cell: (r) => (
                                    <bdi dir="ltr" className="font-mono text-xs" title={`${r.image}:${r.tag ?? ""}`}>
                                        {r.image.split("/").pop()}
                                        {r.tag ? `:${r.tag.slice(0, 12)}` : ""}
                                    </bdi>
                                ),
                            },
                            {
                                key: "state",
                                header: t("containers.state"),
                                sortValue: (r) => r.state,
                                cell: (r) => (
                                    <LevelPill level={levelOf(r)}>
                                        {r.health ? t("containers.stateHealth", { state: r.state, health: r.health }) : r.state}
                                    </LevelPill>
                                ),
                            },
                            {
                                key: "uptime",
                                header: t("containers.uptime"),
                                numeric: true,
                                sortValue: (r) => r.uptime_seconds,
                                cell: (r) => formatDuration(r.uptime_seconds, locale),
                            },
                            {
                                key: "restarts",
                                header: t("containers.restarts"),
                                numeric: true,
                                sortValue: (r) => r.restarts,
                                cell: (r) => (r.restarts === null ? "—" : formatNumber(r.restarts, locale)),
                            },
                            {
                                key: "cpu",
                                header: t("containers.cpu"),
                                numeric: true,
                                sortValue: (r) => r.cpu_ratio,
                                cell: (r) => formatPercent(r.cpu_ratio, locale, 1),
                            },
                            {
                                key: "memory",
                                header: t("containers.memory"),
                                numeric: true,
                                sortValue: (r) => r.memory_used_bytes,
                                cell: (r) =>
                                    r.memory_used_bytes === null
                                        ? "—"
                                        : r.memory_limit_bytes
                                          ? `${formatBytes(r.memory_used_bytes, locale)} / ${formatBytes(r.memory_limit_bytes, locale)}`
                                          : formatBytes(r.memory_used_bytes, locale),
                            },
                            {
                                key: "net",
                                header: t("containers.network"),
                                numeric: true,
                                sortValue: (r) => (r.network_rx_bytes ?? 0) + (r.network_tx_bytes ?? 0),
                                cell: (r) =>
                                    r.network_rx_bytes === null
                                        ? "—"
                                        : t("containers.rxTx", {
                                              rx: formatBytes(r.network_rx_bytes, locale),
                                              tx: formatBytes(r.network_tx_bytes ?? 0, locale),
                                          }),
                            },
                        ]}
                    />
                ) : (
                    <div className="p-4">
                        <Unavailable reason={section.reason} />
                    </div>
                )}
            </Panel>
            <div className="grid gap-4 lg:grid-cols-2">
                <InfraChart
                    title={t("chart.containerCpu")}
                    description={t("chart.top5")}
                    series={pickSeries(series.data?.series, "container.cpu_ratio", "container")}
                    range={range}
                    format={(v) => formatPercent(v, locale, 1)}
                    loading={series.isLoading}
                />
                <InfraChart
                    title={t("chart.containerMemory")}
                    description={t("chart.top5")}
                    series={pickSeries(series.data?.series, "container.mem_bytes", "container")}
                    range={range}
                    format={(v) => formatBytes(v, locale)}
                    loading={series.isLoading}
                />
            </div>
        </div>
    );
}
