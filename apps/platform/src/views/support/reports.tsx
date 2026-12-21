"use client";

import { useLocale, useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useMemo, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { Page, Panel } from "#/components/Panel";
import { StatGrid, StatTile } from "#/components/StatTile";
import { formatDuration, localizedName, SupportSubnav } from "#/components/support/SupportParts";
import { TabStrip } from "#/components/TabStrip";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Clock, Inbox, Smile, TriangleAlert } from "#/icons";
import { formatChartTick, formatNumber, percentSign } from "#/lib/format";
import { useSupportCategories, useSupportReport, useSupportTeams } from "#/lib/queries/support";
import { routes } from "#/lib/routes";
import type { SupportReport } from "#/lib/types";
import { cn } from "#/lib/utils";

type SupportT = ReturnType<typeof useTranslations<"Support">>;
const RANGES = ["7", "30", "90"] as const;
const GROUPS = ["topic", "team", "operator", "tier"] as const;
type Group = (typeof GROUPS)[number];

function rangeOf(days: number): { from: string; to: string } {
    const to = new Date();
    const from = new Date(to.getTime() - (days - 1) * 86_400_000);
    return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/**
 * Console → Support → Reports (`docs/support.md` §3 "Reporting"): the KPI strip (open backlog,
 * breached now, today's median first response, 30-day CSAT), then for the chosen range: created /
 * solved / backlog per day, first response and resolution as p50 / p90 in business and calendar
 * time, SLA attainment, replies to resolve, reopen rate, CSAT (%عالی − %ناراضی) and deflection,
 * breakdowns by topic, team, operator and plan tier, and the busiest-hours heatmap (Saturday first,
 * Tehran time). Medians only, never means.
 */
export function SupportReportsView() {
    const t = useTranslations("Support");
    const locale = useLocale();
    const [range, setRange] = useQueryState("range", parseAsStringLiteral(RANGES).withDefault("30"));
    const span = useMemo(() => rangeOf(Number(range)), [range]);
    const report = useSupportReport(span);
    const data = report.data;
    const pct = (value: number | null) => (value === null ? "—" : `${formatNumber(value, locale)}${percentSign(locale)}`);
    const dur = (value: number | null) => (value === null ? "—" : formatDuration(value, t, locale));

    return (
        <Page>
            <PageHeader title={t("reports.title")} description={t("reports.subtitle")} />
            <SupportSubnav />

            {data ? (
                <StatGrid className="2xl:grid-cols-4 md:grid-cols-4">
                    <StatTile
                        label={t("reports.kpiBacklog")}
                        icon={Inbox}
                        value={formatNumber(data.kpis.open_backlog, locale)}
                        empty={data.kpis.open_backlog === 0}
                        href={routes.support.inbox.generate()}
                    />
                    <StatTile
                        label={t("reports.kpiBreached")}
                        icon={TriangleAlert}
                        value={formatNumber(data.kpis.breached_now, locale)}
                        tone={data.kpis.breached_now > 0 ? "danger" : "default"}
                        empty={data.kpis.breached_now === 0}
                        href={routes.support.inbox.generate(undefined, { view: "sla" })}
                    />
                    <StatTile
                        label={t("reports.kpiFrtToday")}
                        icon={Clock}
                        value={dur(data.kpis.first_response_today_p50)}
                        empty={data.kpis.first_response_today_p50 === null}
                        sub={t("reports.businessTime")}
                    />
                    <StatTile
                        label={t("reports.kpiCsat")}
                        icon={Smile}
                        value={data.kpis.csat_30d === null ? "—" : formatNumber(data.kpis.csat_30d, locale)}
                        empty={data.kpis.csat_30d === null}
                        sub={t("reports.csatFormula")}
                    />
                </StatGrid>
            ) : (
                <Skeleton className="h-24 w-full" />
            )}

            <TabStrip
                variant="pills"
                label={t("reports.range")}
                value={range}
                onChange={(next) => void setRange(next === "30" ? null : next)}
                items={RANGES.map((key) => ({ key, label: t("reports.lastDays", { n: formatNumber(Number(key), locale) }) }))}
            />

            {report.isPending || !data ? (
                <Skeleton className="h-80 w-full" />
            ) : (
                <div className={cn("flex flex-col gap-4", report.isPlaceholderData && "opacity-60")}>
                    {data.truncated ? <p className="text-warning text-xs">{t("reports.truncated")}</p> : null}
                    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                        <Panel title={t("reports.volume")} description={t("reports.volumeHint")}>
                            <VolumeChart series={data.series} locale={locale} t={t} />
                        </Panel>
                        <Panel title={t("reports.quality")}>
                            <dl className="grid grid-cols-2 gap-3 text-sm">
                                <Metric label={t("reports.slaAttainment")} value={pct(data.sla_attainment)} />
                                <Metric
                                    label={t("reports.repliesToResolve")}
                                    value={data.replies_to_resolve === null ? "—" : formatNumber(data.replies_to_resolve, locale)}
                                />
                                <Metric label={t("reports.reopenRate")} value={pct(data.reopen_rate)} />
                                <Metric label={t("reports.deflection")} value={pct(data.deflection.rate)} />
                                <Metric
                                    label={t("reports.csat")}
                                    value={data.csat.score === null ? "—" : formatNumber(data.csat.score, locale)}
                                    sub={t("reports.csatCounts", {
                                        great: formatNumber(data.csat.great, locale),
                                        okay: formatNumber(data.csat.okay, locale),
                                        unhappy: formatNumber(data.csat.unhappy, locale),
                                    })}
                                />
                            </dl>
                        </Panel>
                    </div>

                    <Panel title={t("reports.times")} description={t("reports.timesHint")} flush>
                        <Table className="console-table">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{t("reports.measure")}</TableHead>
                                    <TableHead>{t("reports.p50Business")}</TableHead>
                                    <TableHead>{t("reports.p90Business")}</TableHead>
                                    <TableHead>{t("reports.p50Calendar")}</TableHead>
                                    <TableHead>{t("reports.p90Calendar")}</TableHead>
                                    <TableHead>{t("reports.sample")}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {(["first_response", "resolution"] as const).map((key) => (
                                    <TableRow key={key}>
                                        <TableCell className="font-medium">{t(`reports.${key}`)}</TableCell>
                                        <TableCell className="tabular-nums">{dur(data[key].business.p50)}</TableCell>
                                        <TableCell className="tabular-nums">{dur(data[key].business.p90)}</TableCell>
                                        <TableCell className="tabular-nums">{dur(data[key].calendar.p50)}</TableCell>
                                        <TableCell className="tabular-nums">{dur(data[key].calendar.p90)}</TableCell>
                                        <TableCell className="text-muted-foreground tabular-nums">
                                            {formatNumber(data[key].business.n, locale)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Panel>

                    <Breakdowns data={data} t={t} locale={locale} />

                    <Panel title={t("reports.heatmap")} description={t("reports.heatmapHint")}>
                        <Heatmap heatmap={data.heatmap} t={t} locale={locale} />
                    </Panel>
                </div>
            )}
        </Page>
    );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="font-semibold text-lg tabular-nums">{value}</dd>
            {sub ? <dd className="text-muted-foreground text-xs">{sub}</dd> : null}
        </div>
    );
}

/**
 * Created and solved per day as paired bars, backlog as the number under each day on hover. Hand
 * drawn with flex boxes: a page this size does not need the charting library.
 */
function VolumeChart({ series, locale, t }: { series: SupportReport["series"]; locale: string; t: SupportT }) {
    const max = Math.max(1, ...series.map((d) => Math.max(d.created, d.solved)));
    const step = Math.max(1, Math.ceil(series.length / 10));
    return (
        <figure className="flex flex-col gap-2" aria-label={t("reports.volume")}>
            <div className="flex h-44 items-end gap-px">
                {series.map((day) => (
                    <div
                        key={day.day}
                        className="flex h-full min-w-0 flex-1 items-end justify-center gap-px"
                        title={t("reports.dayTip", {
                            day: formatChartTick(day.day, locale),
                            created: formatNumber(day.created, locale),
                            solved: formatNumber(day.solved, locale),
                            backlog: formatNumber(day.backlog, locale),
                        })}
                    >
                        <span
                            className="w-1/2 max-w-3 rounded-t-sm bg-chart-1"
                            style={{ height: `${(day.created / max) * 100}%` }}
                        />
                        <span
                            className="w-1/2 max-w-3 rounded-t-sm bg-chart-2"
                            style={{ height: `${(day.solved / max) * 100}%` }}
                        />
                    </div>
                ))}
            </div>
            <div className="flex gap-px text-[10px] text-muted-foreground">
                {series.map((day, index) => (
                    <span key={day.day} className="min-w-0 flex-1 truncate text-center">
                        {index % step === 0 ? formatChartTick(day.day, locale) : ""}
                    </span>
                ))}
            </div>
            <figcaption className="flex gap-4 text-muted-foreground text-xs">
                <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-sm bg-chart-1" aria-hidden="true" />
                    {t("reports.created")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-sm bg-chart-2" aria-hidden="true" />
                    {t("reports.solved")}
                </span>
            </figcaption>
        </figure>
    );
}

function Breakdowns({ data, t, locale }: { data: SupportReport; t: SupportT; locale: string }) {
    const [group, setGroup] = useState<Group>("topic");
    const categories = useSupportCategories();
    const teams = useSupportTeams();
    const rows = { topic: data.by_topic, team: data.by_team, operator: data.by_operator, tier: data.by_tier }[group];
    const nameOf = (key: string, name?: string | null) => {
        if (group === "topic") return localizedName(categories.data?.find((c) => c.key === key)?.name, locale, key);
        if (group === "team") return localizedName(teams.data?.find((c) => c.key === key)?.name, locale, key);
        if (group === "operator") return name ?? key;
        return key;
    };
    const dur = (value: number | null) => (value === null ? "—" : formatDuration(value, t, locale));
    return (
        <Panel title={t("reports.breakdown")} flush>
            <div className="px-4 pt-2">
                <TabStrip
                    variant="pills"
                    label={t("reports.breakdown")}
                    value={group}
                    onChange={setGroup}
                    items={GROUPS.map((key) => ({ key, label: t(`reports.by.${key}`) }))}
                />
            </div>
            <Table className="console-table">
                <TableHeader>
                    <TableRow>
                        <TableHead>{t(`reports.by.${group}`)}</TableHead>
                        <TableHead>{t("reports.created")}</TableHead>
                        <TableHead>{t("reports.solved")}</TableHead>
                        <TableHead>{t("reports.frtP50")}</TableHead>
                        <TableHead>{t("reports.resolutionP50")}</TableHead>
                        <TableHead>{t("reports.slaAttainment")}</TableHead>
                        <TableHead>{t("reports.csat")}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.length === 0 ? (
                        <TableRow>
                            <TableCell colSpan={7} className="text-center text-muted-foreground">
                                {t("reports.noData")}
                            </TableCell>
                        </TableRow>
                    ) : (
                        [...rows]
                            .sort((a, b) => b.created - a.created)
                            .map((row) => (
                                <TableRow key={row.key}>
                                    <TableCell className="font-medium">
                                        <bdi dir="auto">
                                            {nameOf(row.key, "name" in row ? (row.name as string | null) : null)}
                                        </bdi>
                                    </TableCell>
                                    <TableCell className="tabular-nums">{formatNumber(row.created, locale)}</TableCell>
                                    <TableCell className="tabular-nums">{formatNumber(row.solved, locale)}</TableCell>
                                    <TableCell className="tabular-nums">{dur(row.first_response_p50)}</TableCell>
                                    <TableCell className="tabular-nums">{dur(row.resolution_p50)}</TableCell>
                                    <TableCell className="tabular-nums">
                                        {row.sla_attainment === null
                                            ? "—"
                                            : `${formatNumber(row.sla_attainment, locale)}${percentSign(locale)}`}
                                    </TableCell>
                                    <TableCell className="tabular-nums">
                                        {row.csat_score === null
                                            ? "—"
                                            : t("reports.csatWithCount", {
                                                  score: formatNumber(row.csat_score, locale),
                                                  n: formatNumber(row.csat_count, locale),
                                              })}
                                    </TableCell>
                                </TableRow>
                            ))
                    )}
                </TableBody>
            </Table>
        </Panel>
    );
}

const WEEKDAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;

/** New tickets per Tehran weekday (Saturday first) × hour; darker is busier. */
function Heatmap({ heatmap, t, locale }: { heatmap: number[][]; t: SupportT; locale: string }) {
    const max = Math.max(1, ...heatmap.flat());
    return (
        <div className="overflow-x-auto">
            <div className="grid min-w-[40rem] grid-cols-[3.5rem_repeat(24,minmax(0,1fr))] gap-0.5 text-[10px]">
                <span />
                {Array.from({ length: 24 }, (_, hour) => (
                    <span key={hour} className="text-center text-muted-foreground tabular-nums">
                        {hour % 3 === 0 ? formatNumber(hour, locale) : ""}
                    </span>
                ))}
                {WEEKDAYS.map((day, row) => (
                    <div key={day} className="contents">
                        <span className="self-center text-muted-foreground">{t(`weekday.${day}`)}</span>
                        {Array.from({ length: 24 }, (_, hour) => {
                            const value = heatmap[row]?.[hour] ?? 0;
                            return (
                                <span
                                    key={hour}
                                    title={t("reports.heatTip", {
                                        day: t(`weekday.${day}`),
                                        hour: formatNumber(hour, locale),
                                        n: formatNumber(value, locale),
                                    })}
                                    className="relative h-5 overflow-hidden rounded-[3px] bg-inset"
                                >
                                    <span
                                        className="absolute inset-0 bg-primary"
                                        style={{ opacity: value === 0 ? 0 : 0.15 + (value / max) * 0.85 }}
                                    />
                                </span>
                            );
                        })}
                    </div>
                ))}
            </div>
        </div>
    );
}
