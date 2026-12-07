"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { Panel } from "#/components/Panel";
import { useInfraContainers, useInfraSeries } from "#/lib/queries";
import type { InfraContainer } from "#/lib/types";

import { containerStatus, containerSummary } from "./containers";
import { parseImage, shortDigest } from "./format";
import { InfraChart, pickSeries } from "./InfraChart";
import {
    CopyButton,
    Figure,
    Meter,
    Mono,
    SummaryLine,
    TableSkeleton,
    Unavailable,
    useInfraFormat,
    useInfraLive,
} from "./primitives";
import { type Column, LevelPill, SortableTable } from "./shared";

/** Service name (bold) over the container name (mono), with a copy button for the name. */
function NameCell({ row }: { row: InfraContainer }) {
    const t = useTranslations("Infra");
    return (
        <div className="flex min-w-0 items-center gap-1">
            <div className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{row.service ?? row.name}</span>
                <Mono className="text-muted-foreground" title={`${row.name} · ${row.id}`}>
                    {row.name}
                </Mono>
            </div>
            <CopyButton value={row.name} what={t("copy.containerName")} className="shrink-0" />
        </div>
    );
}

/** `name:tag` in mono; a digest-only image shows `untagged` and the short digest, copyable in full. */
function ImageCell({ row }: { row: InfraContainer }) {
    const t = useTranslations("Infra");
    const ref = parseImage(row.image, row.tag);
    const title = row.revision ? `${ref.full}\n${t("containers.revision", { revision: row.revision })}` : ref.full;
    return (
        <div className="flex min-w-0 max-w-72 items-center gap-1">
            {ref.digest ? (
                <Mono title={title}>
                    <span className="text-muted-foreground">{t("containers.untagged")} </span>
                    {shortDigest(ref.digest)}
                </Mono>
            ) : (
                <Mono title={title}>
                    {ref.name}
                    {ref.tag ? <span className="text-muted-foreground">:{ref.tag}</span> : null}
                </Mono>
            )}
            <CopyButton value={ref.full} what={t("copy.image")} className="shrink-0" />
        </div>
    );
}

/**
 * Containers: every stack container (read-only Docker proxy), problems pinned to the top, a
 * one-line summary above, then top-5 CPU / memory charts.
 */
export function ContainersTab() {
    const t = useTranslations("Infra");
    const f = useInfraFormat();
    const { paused, range } = useInfraLive();
    const query = useInfraContainers(paused);
    const series = useInfraSeries("containers", range, paused);
    const section = query.data?.containers;
    const items = useMemo(() => (section?.available ? (section.items ?? []) : []), [section]);
    const summary = useMemo(() => containerSummary(items), [items]);
    const totals = useMemo(
        () => ({
            cpu: items.reduce((sum, c) => sum + (c.cpu_ratio ?? 0), 0),
            memory: items.reduce((sum, c) => sum + (c.memory_used_bytes ?? 0), 0),
        }),
        [items],
    );

    const columns: Column<InfraContainer>[] = [
        {
            key: "name",
            header: t("containers.name"),
            className: "min-w-44",
            sortValue: (r) => r.service ?? r.name,
            cell: (r) => <NameCell row={r} />,
        },
        {
            key: "state",
            header: t("containers.state"),
            sortValue: (r) => containerStatus(r).rank,
            cell: (r) => {
                const status = containerStatus(r);
                return (
                    <span title={r.status}>
                        <LevelPill level={status.level}>
                            {t(`containers.status.${status.word}`, { code: status.code ?? 0, state: r.state })}
                        </LevelPill>
                    </span>
                );
            },
        },
        {
            key: "uptime",
            header: t("containers.uptime"),
            numeric: true,
            sortValue: (r) => (r.state === "running" ? r.uptime_seconds : null),
            cell: (r) =>
                r.state === "running" && r.uptime_seconds !== null ? (
                    f.duration(r.uptime_seconds)
                ) : (
                    <span className="text-faint">—</span>
                ),
        },
        {
            key: "restarts",
            header: t("containers.restarts"),
            numeric: true,
            hint: t("containers.restartsHint"),
            sortValue: (r) => r.restarts,
            cell: (r) => (
                <Figure value={r.restarts} alert="warning">
                    {f.number(r.restarts)}
                </Figure>
            ),
        },
        {
            key: "cpu",
            header: t("containers.cpu"),
            numeric: true,
            hint: t("containers.cpuHint"),
            sortValue: (r) => r.cpu_ratio,
            cell: (r) => (r.cpu_ratio === null ? <span className="text-faint">—</span> : f.percent(r.cpu_ratio, 1)),
        },
        {
            key: "memory",
            header: t("containers.memory"),
            numeric: true,
            hint: t("containers.memoryHint"),
            className: "w-44",
            sortValue: (r) => r.memory_used_bytes,
            cell: (r) =>
                r.memory_used_bytes === null ? (
                    <span className="text-faint">—</span>
                ) : (
                    <Meter
                        used={r.memory_used_bytes}
                        limit={r.memory_limit_bytes}
                        text={f.bytesOf(r.memory_used_bytes, r.memory_limit_bytes)}
                    />
                ),
        },
        {
            key: "net",
            header: t("containers.network"),
            numeric: true,
            hint: t("containers.networkHint"),
            sortValue: (r) => (r.network_rx_bytes === null ? null : r.network_rx_bytes + (r.network_tx_bytes ?? 0)),
            cell: (r) =>
                r.network_rx_bytes === null ? (
                    <span className="text-faint">—</span>
                ) : (
                    <span
                        className="inline-flex gap-3"
                        aria-label={t("containers.rxTxLabel", {
                            rx: f.bytes(r.network_rx_bytes),
                            tx: f.bytes(r.network_tx_bytes),
                        })}
                    >
                        <span>
                            <span className="text-muted-foreground" aria-hidden="true">
                                ↓{" "}
                            </span>
                            {f.bytes(r.network_rx_bytes)}
                        </span>
                        <span>
                            <span className="text-muted-foreground" aria-hidden="true">
                                ↑{" "}
                            </span>
                            {f.bytes(r.network_tx_bytes)}
                        </span>
                    </span>
                ),
        },
        {
            key: "image",
            header: t("containers.image"),
            sortValue: (r) => parseImage(r.image, r.tag).full,
            cell: (r) => <ImageCell row={r} />,
        },
    ];

    let body;
    if (!section) body = <TableSkeleton rows={6} />;
    else if (!section.available)
        body = (
            <div className="p-4">
                <Unavailable reason={section.reason} />
            </div>
        );
    else
        body = (
            <>
                {items.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-border-subtle border-b px-4 py-2.5">
                        <SummaryLine
                            label={t("containers.summaryLabel")}
                            items={summary.map((s) => ({
                                key: s.key,
                                level: s.level,
                                label: t(`containers.bucket.${s.key}`, { count: s.count }),
                            }))}
                        />
                        <span className="text-muted-foreground text-xs tabular-nums">
                            {t("containers.totals", { cpu: f.percent(totals.cpu, 1), memory: f.bytes(totals.memory) })}
                        </span>
                    </div>
                ) : null}
                <SortableTable
                    label={t("containers.title")}
                    rows={items}
                    rowKey={(r) => r.id}
                    initialSort={{ key: "name", dir: "asc" }}
                    pin={(r) => Math.min(containerStatus(r).rank, 1)}
                    rowClassName={(r) => (containerStatus(r).level === "critical" ? "bg-danger-subtle" : undefined)}
                    empty={<span className="text-muted-foreground text-sm">{t("containers.empty")}</span>}
                    columns={columns}
                />
            </>
        );

    return (
        <div className="flex flex-col gap-5">
            <Panel
                title={t("containers.title")}
                description={
                    query.data?.project ? t("containers.project", { project: query.data.project }) : t("containers.hint")
                }
                flush
            >
                {body}
            </Panel>
            <div className="grid gap-4 lg:grid-cols-2">
                <InfraChart
                    title={t("chart.containerCpu")}
                    description={t("chart.top5")}
                    series={pickSeries(series.data?.series, "container.cpu_ratio", "container")}
                    range={range}
                    format={(v) => f.percent(v, 1)}
                    loading={series.isLoading}
                />
                <InfraChart
                    title={t("chart.containerMemory")}
                    description={t("chart.top5")}
                    series={pickSeries(series.data?.series, "container.mem_bytes", "container")}
                    range={range}
                    format={(v) => f.bytes(v)}
                    loading={series.isLoading}
                />
            </div>
        </div>
    );
}
