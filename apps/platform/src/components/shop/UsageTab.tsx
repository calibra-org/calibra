"use client";

import { SegmentedControl, SegmentedControlItem } from "@calibra/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import { bandFor, levelOf } from "#/components/charts/severity";
import { formatDecimal, formatMs, formatPercent } from "#/components/infrastructure/format";
import { InfraChart, pickSeries } from "#/components/infrastructure/InfraChart";
import { LevelPill } from "#/components/infrastructure/primitives";
import { GradedValue } from "#/components/infrastructure/ShopsTab";
import { StatTile } from "#/components/StatTile";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, Database, Gauge, HardDrive, TriangleAlert } from "#/icons";
import { formatBytes, formatCount, formatDateTime, formatMoneyCompact } from "#/lib/format";
import { useTenantUsage } from "#/lib/queries";
import type { InfraRange } from "#/lib/types";
import { cn } from "#/lib/utils";

const RANGES = ["1h", "24h", "7d"] as const;
/** Bucket widths the usage endpoint uses (traffic ≥ 5 min, usage snapshots hourly). */
const TRAFFIC_STEP: Record<InfraRange, number> = { "1h": 300_000, "24h": 900_000, "7d": 7_200_000 };
const USAGE_STEP: Record<InfraRange, number> = { "1h": 3_600_000, "24h": 3_600_000, "7d": 7_200_000 };

/**
 * Shop detail → Usage (`?tab=usage&urange=`): what this shop costs the platform. Share-of-platform
 * tiles (requests, DB estimate, media) and graded 5xx rate / mean latency, then the shop's own
 * charts over time — traffic (requests per minute, 5xx rate and mean latency with their warning /
 * critical bands, slow requests) and growth (DB size, media, catalog, customers, messages, jobs,
 * gateway payments). Polls every minute while visible; the API memoises it.
 */
export function UsageTab({ id }: { id: string }) {
    const t = useTranslations("Usage");
    const ti = useTranslations("Infra");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const [range, setRange] = useQueryState("urange", parseAsStringLiteral(RANGES).withDefault("24h"));
    const query = useTenantUsage(id, range);
    const data = query.data;

    if (query.isError && !data) {
        return (
            <EmptyState
                icon={TriangleAlert}
                title={tc("errorTitle")}
                description={tc("error")}
                action={
                    <Button variant="outline" onClick={() => query.refetch()}>
                        {tc("retry")}
                    </Button>
                }
            />
        );
    }

    const now = data?.current;
    const fleet = data?.fleet;
    const share = (part: number, whole: number | undefined) =>
        whole && whole > 0 ? t("shareOf", { share: formatPercent(part / whole, locale, part / whole < 0.1 ? 1 : 0) }) : "—";
    const all = data?.series;
    const bands = data?.thresholds;
    const loading = query.isPending;
    const usageEmpty = t("noSnapshot");
    const trafficEmpty = t("noTraffic");

    return (
        <div className={cn("flex flex-col gap-5 transition-opacity", query.isPlaceholderData && "opacity-60")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
                    {now ? <LevelPill level={now.level}>{t(`level.${now.level}`)}</LevelPill> : null}
                    {data?.usage_sampled_at ? (
                        <span>{t("snapshotAt", { at: formatDateTime(data.usage_sampled_at, locale) })}</span>
                    ) : null}
                </div>
                <SegmentedControl
                    aria-label={ti("range")}
                    value={range}
                    onValueChange={(next) => void setRange(next === "24h" ? null : next)}
                >
                    {RANGES.map((r) => (
                        <SegmentedControlItem key={r} value={r}>
                            {ti(`rangeOption.${r}`)}
                        </SegmentedControlItem>
                    ))}
                </SegmentedControl>
            </div>

            <div className="grid auto-rows-fr grid-cols-2 gap-3 xl:grid-cols-5">
                {!now ? (
                    ["a", "b", "c", "d", "e"].map((k) => <Skeleton key={k} className="h-[8.375rem] rounded-lg" />)
                ) : (
                    <>
                        <StatTile
                            label={t("requests")}
                            icon={Activity}
                            value={formatCount(now.requests, locale)}
                            sub={share(now.requests, fleet?.requests)}
                            spark={now.spark}
                            empty={now.requests === 0}
                        />
                        <StatTile
                            label={t("errorRate")}
                            icon={TriangleAlert}
                            value={
                                <GradedValue
                                    text={now.error_rate === null ? "—" : formatPercent(now.error_rate, locale, 1)}
                                    value={now.error_rate}
                                    band={bandFor(bands, "tenant.error_rate")}
                                />
                            }
                            sub={
                                now.error_rate === null
                                    ? t("lowTraffic", { n: formatCount(data.method.min_requests_for_rate, locale) })
                                    : t("errorsCount", { n: formatCount(now.errors, locale) })
                            }
                            tone={toneOf(now.error_rate, bands)}
                        />
                        <StatTile
                            label={t("latency")}
                            icon={Gauge}
                            value={
                                <GradedValue
                                    text={formatMs(now.avg_latency_ms, locale)}
                                    value={now.requests >= data.method.min_requests_for_rate ? now.avg_latency_ms : null}
                                    band={bandFor(bands, "tenant.latency_ms")}
                                />
                            }
                            sub={t("slowCount", { n: formatCount(now.slow, locale) })}
                        />
                        <StatTile
                            label={t("db")}
                            icon={Database}
                            value={formatBytes(now.db_bytes, locale)}
                            sub={share(now.db_bytes, fleet?.db_bytes)}
                            empty={now.db_bytes === 0}
                        />
                        <StatTile
                            label={t("media")}
                            icon={HardDrive}
                            value={formatBytes(now.media_bytes, locale)}
                            sub={share(now.media_bytes, fleet?.media_bytes)}
                            empty={now.media_bytes === 0}
                        />
                    </>
                )}
            </div>

            <section className="flex flex-col gap-3">
                <h2 className="font-semibold text-sm">{t("traffic")}</h2>
                <div className="grid gap-4 lg:grid-cols-2">
                    <InfraChart
                        title={t("chartRequests")}
                        series={pickSeries(all, "tenant.requests", undefined, t("chartRequests"))}
                        range={range}
                        stepMs={TRAFFIC_STEP[range]}
                        format={(v) => formatDecimal(v, locale, 1)}
                        loading={loading}
                        emptyText={trafficEmpty}
                    />
                    <InfraChart
                        title={t("chartErrorRate")}
                        series={pickSeries(all, "tenant.error_rate", undefined, t("chartErrorRate"))}
                        range={range}
                        stepMs={TRAFFIC_STEP[range]}
                        format={(v) => formatPercent(v, locale, 1)}
                        yFloor={0.05}
                        band={bandFor(bands, "tenant.error_rate")}
                        loading={loading}
                        emptyText={trafficEmpty}
                    />
                    <InfraChart
                        title={t("chartLatency")}
                        series={pickSeries(all, "tenant.latency_ms", undefined, t("chartLatency"))}
                        range={range}
                        stepMs={TRAFFIC_STEP[range]}
                        format={(v) => formatMs(v, locale)}
                        band={bandFor(bands, "tenant.latency_ms")}
                        loading={loading}
                        emptyText={trafficEmpty}
                    />
                    <InfraChart
                        title={t("chartSlow")}
                        series={pickSeries(all, "tenant.slow", undefined, t("chartSlow"))}
                        range={range}
                        stepMs={TRAFFIC_STEP[range]}
                        format={(v) => formatDecimal(v, locale, 0)}
                        loading={loading}
                        emptyText={trafficEmpty}
                    />
                </div>
            </section>

            <section className="flex flex-col gap-3">
                <h2 className="font-semibold text-sm">{t("growth")}</h2>
                <div className="grid gap-4 lg:grid-cols-2">
                    <InfraChart
                        title={t("chartDb")}
                        description={t("chartDbHint")}
                        series={pickSeries(all, "tenant.db_bytes", undefined, t("chartDb"))}
                        range={range}
                        stepMs={USAGE_STEP[range]}
                        format={(v) => formatBytes(v, locale)}
                        loading={loading}
                        emptyText={usageEmpty}
                    />
                    <InfraChart
                        title={t("chartMedia")}
                        series={pickSeries(all, "tenant.media_bytes", undefined, t("chartMedia"))}
                        range={range}
                        stepMs={USAGE_STEP[range]}
                        format={(v) => formatBytes(v, locale)}
                        loading={loading}
                        emptyText={usageEmpty}
                    />
                    <InfraChart
                        title={t("chartCatalog")}
                        series={[
                            ...pickSeries(all, "tenant.products", undefined, t("products")),
                            ...pickSeries(all, "tenant.orders", undefined, t("orders")),
                            ...pickSeries(all, "tenant.customers", undefined, t("customers")),
                        ]}
                        range={range}
                        stepMs={USAGE_STEP[range]}
                        format={(v) => formatCount(Math.round(v), locale)}
                        loading={loading}
                        emptyText={usageEmpty}
                    />
                    <InfraChart
                        title={t("chartMessages")}
                        description={t("recentHint", { hours: formatCount(data?.method.recent_hours ?? 24, locale) })}
                        series={[
                            ...pickSeries(all, "tenant.sms", undefined, t("sms")),
                            ...pickSeries(all, "tenant.emails", undefined, t("emails")),
                            ...pickSeries(all, "tenant.jobs", undefined, t("jobs")),
                        ]}
                        range={range}
                        stepMs={USAGE_STEP[range]}
                        format={(v) => formatCount(Math.round(v), locale)}
                        loading={loading}
                        emptyText={usageEmpty}
                    />
                </div>
                {now && now.payments > 0 ? (
                    <p className="text-muted-foreground text-xs">
                        {t("payments", {
                            count: formatCount(now.payments, locale),
                            amount: formatMoneyCompact(now.payment_amount, locale),
                            hours: formatCount(data.method.recent_hours, locale),
                        })}
                    </p>
                ) : null}
            </section>
        </div>
    );
}

function toneOf(rate: number | null, bands: Parameters<typeof bandFor>[0]): "default" | "warning" | "danger" {
    const level = levelOf(rate, bandFor(bands, "tenant.error_rate"));
    if (level === "critical") return "danger";
    if (level === "warning") return "warning";
    return "default";
}
