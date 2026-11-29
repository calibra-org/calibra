"use client";

import { SegmentedControl, SegmentedControlItem } from "@calibra/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useState } from "react";

import { ContainersTab } from "#/components/infrastructure/ContainersTab";
import { DatabaseTab } from "#/components/infrastructure/DatabaseTab";
import { formatDuration, formatMs, formatPercent } from "#/components/infrastructure/format";
import { OverviewTab } from "#/components/infrastructure/OverviewTab";
import { InfraLiveProvider, LevelPill, Unavailable, UpdatedAgo } from "#/components/infrastructure/primitives";
import { QueuesTab } from "#/components/infrastructure/QueuesTab";
import { ShopsTab } from "#/components/infrastructure/ShopsTab";
import { StorageTab } from "#/components/infrastructure/StorageTab";
import { PageHeader } from "#/components/PageHeader";
import { Reveal } from "#/components/Reveal";
import { TabStrip } from "#/components/TabStrip";
import { Button } from "#/components/ui/button";
import { Pause, Play } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useInfraOverview } from "#/lib/queries";
import type { InfraCheck } from "#/lib/types";

export const INFRA_TABS = ["overview", "shops", "containers", "database", "queues", "storage"] as const;
export const INFRA_RANGES = ["1h", "24h", "7d"] as const;

/** One header pill's text: the check name plus its figure in the unit that check measures. */
function checkText(check: InfraCheck, t: ReturnType<typeof useTranslations<"Infra">>, locale: string): string {
    let name = t(`check.${check.key}`);
    if (check.key === "disk" && check.label) name = t("check.diskOf", { label: check.label });
    if (check.key === "queue_depth" && check.label) name = t("check.queueDepthOf", { label: check.label });
    if (check.value === null) return name;
    switch (check.key) {
        case "cpu":
        case "memory":
        case "disk":
        case "db_connections":
        case "redis_memory":
            return `${name} ${formatPercent(check.value, locale)}`;
        case "error_rate":
            return `${name} ${formatPercent(check.value, locale, 1)}`;
        case "queue_oldest":
        case "worker":
            return check.value > 0 ? `${name} ${formatDuration(check.value, locale)}` : name;
        case "latency":
            return `${name} ${formatMs(check.value, locale)}`;
        case "backup_age":
            return `${name} ${formatDuration(check.value * 3600, locale)}`;
        default:
            return `${name} ${formatNumber(check.value, locale)}`;
    }
}

/**
 * Console → Infrastructure (`/infrastructure?tab=&range=`): a read-only view of the box. The header
 * shows the overall level, one pill per health check (OK / warning / critical, from the API's
 * thresholds), "updated Xs ago", a pause toggle and the chart range. The overview snapshot polls
 * every 10s; polling stops while the browser tab is hidden or paused, and backs off on errors.
 * Each tab fetches only its own payload + one timeseries request.
 */
export function InfrastructureView() {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(INFRA_TABS).withDefault("overview"));
    const [range, setRange] = useQueryState("range", parseAsStringLiteral(INFRA_RANGES).withDefault("1h"));
    const [paused, setPaused] = useState(false);
    const overview = useInfraOverview(paused);
    const data = overview.data;
    const checks = data?.status.checks ?? [];
    const flagged = checks.filter((c) => c.level !== "ok" && c.level !== "unknown");
    const healthy = checks.filter((c) => c.level === "ok");

    return (
        <InfraLiveProvider value={{ paused, range }}>
            <Reveal className="flex flex-col gap-5">
                <PageHeader
                    title={t("title")}
                    badges={data ? <LevelPill level={data.status.level}>{t(`overall.${data.status.level}`)}</LevelPill> : null}
                    description={t("subtitle")}
                    actions={
                        <>
                            <UpdatedAgo at={overview.dataUpdatedAt} paused={paused} />
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setPaused((p) => !p)}
                                aria-pressed={paused}
                                aria-label={paused ? t("resume") : t("pause")}
                            >
                                {paused ? (
                                    <Play className="size-3.5" aria-hidden="true" />
                                ) : (
                                    <Pause className="size-3.5" aria-hidden="true" />
                                )}
                                <span>{paused ? t("resume") : t("pause")}</span>
                            </Button>
                            <SegmentedControl
                                aria-label={t("range")}
                                value={range}
                                onValueChange={(next) => void setRange(next === "1h" ? null : next)}
                            >
                                {INFRA_RANGES.map((r) => (
                                    <SegmentedControlItem key={r} value={r}>
                                        {t(`rangeOption.${r}`)}
                                    </SegmentedControlItem>
                                ))}
                            </SegmentedControl>
                        </>
                    }
                />

                {overview.isError && !data ? <Unavailable reason="unreachable" /> : null}

                {checks.length > 0 ? (
                    <ul className="flex flex-wrap items-center gap-1.5" aria-label={t("checksLabel")}>
                        {[...flagged, ...healthy].map((check) => (
                            <li key={`${check.key}:${check.label ?? ""}`}>
                                <LevelPill level={check.level}>
                                    <bdi>{checkText(check, t, locale)}</bdi>
                                </LevelPill>
                            </li>
                        ))}
                    </ul>
                ) : null}

                <TabStrip
                    label={t("title")}
                    value={tab}
                    onChange={(key) => void setTab(key === "overview" ? null : key)}
                    items={INFRA_TABS.map((key) => ({ key, label: t(`tab.${key}`) }))}
                />

                {tab === "overview" ? <OverviewTab data={data} /> : null}
                {tab === "shops" ? <ShopsTab /> : null}
                {tab === "containers" ? <ContainersTab /> : null}
                {tab === "database" ? <DatabaseTab /> : null}
                {tab === "queues" ? <QueuesTab /> : null}
                {tab === "storage" ? <StorageTab /> : null}
            </Reveal>
        </InfraLiveProvider>
    );
}
