"use client";

import { SegmentedControl, SegmentedControlItem } from "@calibra/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import { formatPercent } from "#/components/infrastructure/format";
import { InfraChart } from "#/components/infrastructure/InfraChart";
import type { ChartSeries } from "#/components/infrastructure/InfraChart";
import { SortableTable } from "#/components/infrastructure/primitives";
import { Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Activity, Gauge, Info, MousePointerClick, Server, Timer, TriangleAlert } from "#/icons";
import { formatCount } from "#/lib/format";
import { useTenantVitals } from "#/lib/queries";
import type { VitalGroupRow, VitalPageRow, VitalSummary, VitalsRange } from "#/lib/types";
import { cn } from "#/lib/utils";
import { ALL_VITALS, CORE_VITALS, levelOfRating, ratingSplit, vitalBand, vitalChangePct, type VitalMetric } from "#/lib/vitals";

import { formatVital, RatedVital } from "./vitals-parts";

const RANGES = ["7d", "28d", "90d"] as const;
const DAY_MS = 86_400_000;

const ICON: Record<VitalMetric, typeof Activity> = {
    LCP: Timer,
    INP: MousePointerClick,
    CLS: Activity,
    FCP: Gauge,
    TTFB: Server,
};

function toneOf(rating: string | null): "default" | "warning" | "danger" {
    const level = levelOfRating(rating);
    if (level === "critical") return "danger";
    if (level === "warning") return "warning";
    return "default";
}

/**
 * Shop detail → Speed (`?tab=speed&vrange=`): how fast the shop is for its real visitors, from the
 * Web Vitals its storefront collects (the same figures as the shop's own Audience → Speed card).
 * p75 tiles per metric graded by rating with the week-on-period change, the daily p75 of the three
 * Core Web Vitals against their good / poor bands, then device, page type and slowest-page tables.
 */
export function SpeedTab({ id }: { id: string }) {
    const t = useTranslations("Speed");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const [range, setRange] = useQueryState("vrange", parseAsStringLiteral(RANGES).withDefault("28d"));
    const query = useTenantVitals(id, range as VitalsRange);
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

    const metric = (key: VitalMetric) => data?.metrics.find((row) => row.metric === key);
    const threshold = (key: VitalMetric) => data?.thresholds.find((row) => row.metric === key);
    const sub = (summary: VitalSummary) => {
        const split = ratingSplit(summary);
        const change = vitalChangePct(summary.p75, summary.previous_p75);
        const parts = [t("goodShare", { share: formatPercent(split.good, locale) })];
        if (change !== null && change !== 0) {
            parts.push(t(change < 0 ? "faster" : "slower", { percent: formatPercent(Math.abs(change) / 100, locale) }));
        }
        return parts.join(" · ");
    };
    const series = (key: VitalMetric): ChartSeries[] => [
        {
            id: key,
            label: key,
            points: (data?.intervals ?? []).flatMap((point) =>
                point[key] === null ? [] : [{ t: `${point.date}T00:00:00Z`, v: point[key] as number }],
            ),
        },
    ];
    const sliceColumns = (labelFor: (key: string) => string) => [
        {
            key: "slice",
            header: t("slice"),
            sortValue: (row: VitalGroupRow) => labelFor(row.key),
            cell: (row: VitalGroupRow) => labelFor(row.key),
        },
        {
            key: "views",
            header: t("views"),
            numeric: true,
            sortValue: (row: VitalGroupRow) => row.views,
            cell: (row: VitalGroupRow) => formatCount(row.views, locale),
        },
        ...CORE_VITALS.map((key) => ({
            key,
            header: key,
            numeric: true,
            sortValue: (row: VitalGroupRow) => row.metrics.find((cell) => cell.metric === key)?.p75 ?? null,
            cell: (row: VitalGroupRow) => {
                const cell = row.metrics.find((c) => c.metric === key);
                return <RatedVital metric={key} value={cell?.p75} rating={cell?.rating} />;
            },
        })),
    ];

    return (
        <div className={cn("flex flex-col gap-5 transition-opacity", query.isPlaceholderData && "opacity-60")}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-2xl text-muted-foreground text-xs">{t("intro")}</p>
                <SegmentedControl
                    aria-label={t("range")}
                    value={range}
                    onValueChange={(next) => void setRange(next === "28d" ? null : (next as (typeof RANGES)[number]))}
                >
                    {RANGES.map((r) => (
                        <SegmentedControlItem key={r} value={r}>
                            {t(`rangeOption.${r}`)}
                        </SegmentedControlItem>
                    ))}
                </SegmentedControl>
            </div>

            {data && !data.has_data ? (
                <EmptyState icon={Gauge} title={t("emptyTitle")} description={t("emptyBody")} />
            ) : (
                <>
                    <StatGrid className="md:grid-cols-3 2xl:grid-cols-5">
                        {!data
                            ? ALL_VITALS.map((key) => <Skeleton key={key} className="h-[8.375rem] rounded-lg" />)
                            : ALL_VITALS.map((key) => {
                                  const summary = metric(key);
                                  if (!summary) return null;
                                  return (
                                      <StatTile
                                          key={key}
                                          label={t(`metric.${key}`)}
                                          icon={ICON[key]}
                                          value={
                                              <RatedVital
                                                  metric={key}
                                                  value={summary.p75}
                                                  rating={summary.rating}
                                                  className="justify-start"
                                              />
                                          }
                                          sub={sub(summary)}
                                          tone={toneOf(summary.rating)}
                                          empty={summary.samples === 0}
                                      />
                                  );
                              })}
                    </StatGrid>

                    <section className="flex flex-col gap-3">
                        <h2 className="font-semibold text-sm">{t("trend")}</h2>
                        <div className="grid gap-4 lg:grid-cols-3">
                            {CORE_VITALS.map((key) => (
                                <InfraChart
                                    key={key}
                                    title={t(`metric.${key}`)}
                                    description={t("bands", {
                                        good: formatVital(key, threshold(key)?.good, locale),
                                        poor: formatVital(key, threshold(key)?.poor, locale),
                                    })}
                                    series={series(key)}
                                    range="7d"
                                    stepMs={DAY_MS}
                                    format={(v) => formatVital(key, v, locale)}
                                    band={vitalBand(threshold(key))}
                                    loading={query.isPending}
                                    emptyText={t("noPoints")}
                                />
                            ))}
                        </div>
                    </section>

                    <div className="grid gap-4 xl:grid-cols-2">
                        <Panel title={t("byDevice")} flush>
                            <SortableTable
                                label={t("byDevice")}
                                rows={data?.devices ?? []}
                                rowKey={(row) => row.key}
                                initialSort={{ key: "views", dir: "desc" }}
                                columns={sliceColumns((key) => t(`device.${key as "mobile"}`))}
                            />
                        </Panel>
                        <Panel title={t("byPageType")} flush>
                            <SortableTable
                                label={t("byPageType")}
                                rows={data?.page_types ?? []}
                                rowKey={(row) => row.key}
                                initialSort={{ key: "views", dir: "desc" }}
                                columns={sliceColumns((key) => t(`pageType.${key as "home"}`))}
                            />
                        </Panel>
                    </div>

                    <Panel title={t("worstTitle")} description={t("worstHint")} flush>
                        <SortableTable<VitalPageRow>
                            label={t("worstTitle")}
                            rows={data?.pages ?? []}
                            rowKey={(row) => row.key}
                            initialSort={{ key: "poor", dir: "desc" }}
                            empty={<p className="px-4 py-6 text-muted-foreground text-sm">{t("worstEmpty")}</p>}
                            columns={[
                                {
                                    key: "path",
                                    header: t("page"),
                                    sortValue: (row) => row.path,
                                    cell: (row) => (
                                        <span className="flex min-w-0 flex-col">
                                            <bdi dir="ltr" className="max-w-[22rem] truncate" title={row.path}>
                                                {row.path}
                                            </bdi>
                                            <span className="text-muted-foreground text-xs">
                                                {t(`pageType.${row.page_type}`)}
                                            </span>
                                        </span>
                                    ),
                                },
                                {
                                    key: "views",
                                    header: t("views"),
                                    numeric: true,
                                    sortValue: (row) => row.views,
                                    cell: (row) => formatCount(row.views, locale),
                                },
                                ...CORE_VITALS.map((key) => ({
                                    key,
                                    header: key,
                                    numeric: true,
                                    sortValue: (row: VitalPageRow) =>
                                        row.metrics.find((cell) => cell.metric === key)?.p75 ?? null,
                                    cell: (row: VitalPageRow) => {
                                        const cell = row.metrics.find((c) => c.metric === key);
                                        return <RatedVital metric={key} value={cell?.p75} rating={cell?.rating} />;
                                    },
                                })),
                                {
                                    key: "poor",
                                    header: t("poorShare"),
                                    numeric: true,
                                    sortValue: (row) => row.poor_share,
                                    cell: (row) => formatPercent(row.poor_share, locale),
                                },
                            ]}
                        />
                    </Panel>

                    {data ? (
                        <p className="flex items-start gap-2 text-muted-foreground text-xs">
                            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                            <span>
                                {data.sample_rate < 1
                                    ? t("sampled", { rate: formatPercent(data.sample_rate, locale) })
                                    : t("allSampled")}{" "}
                                {data.exact ? null : t("approximate")}{" "}
                                {t("samples", { count: formatCount(metric("LCP")?.samples ?? 0, locale) })}
                            </span>
                        </p>
                    ) : null}
                </>
            )}
        </div>
    );
}
