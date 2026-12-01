"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { CardContent, CardDescription, CardHeader, CardRoot, CardTitle } from "#/components/ui/card";
import { ScrollArea } from "#/components/ui/scroll-area";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { formatDate, formatMoney, formatNumber, formatPercent } from "#/lib/format";
import type { AudienceBreakdownRow, AudienceIntervalPoint, AudienceSegmentRow } from "#/lib/queries/audience";
import { cn } from "#/lib/utils";

import {
    AUDIENCE_COLOR,
    DEVICE_COLOR,
    DEVICE_ICON,
    DEVICE_ORDER,
    type DeviceKey,
    deviceShareSeries,
    pct,
    roundedShares,
    VISITOR_COLOR,
} from "./audience-lib";
import { DeviceTrendChart } from "./device-trend-chart";
import { type RankedRow, RankedBars, ShareBar, type ShareSegment, Swatch, ViewToggle, type ViewMode } from "./share-parts";

type T = ReturnType<typeof useTranslations<"Analytics.audience">>;

function useFormatters() {
    const locale = useLocale() as Locale;
    return {
        locale,
        share: (share: number, digits = 1) => formatPercent(pct(share), locale, digits),
        percent: (value: number) => formatPercent(value, locale, 0),
        number: (value: number) => formatNumber(value, locale),
        money: (value: number) => formatMoney(value, locale),
    };
}

/** Card chrome shared by every Audience card: title, optional subtitle, an action slot on the end edge. */
export function AudienceCard({
    title,
    subtitle,
    action,
    className,
    children,
}: {
    title: string;
    subtitle?: string;
    action?: React.ReactNode;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <CardRoot className={cn("gap-0 p-0", className)}>
            <CardHeader className="flex flex-row items-start justify-between gap-3 px-5 pt-5 pb-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <CardTitle className="text-base">{title}</CardTitle>
                    {subtitle ? <CardDescription>{subtitle}</CardDescription> : null}
                </div>
                {action}
            </CardHeader>
            <CardContent className="px-5 pb-5">{children}</CardContent>
        </CardRoot>
    );
}

/** The readout a device's share-bar block and tile show on hover / focus. */
function DeviceDetail({ row, t }: { row: AudienceBreakdownRow; t: T }) {
    const f = useFormatters();
    return (
        <div className="flex flex-col gap-0.5">
            <span className="font-semibold">{t(`devices.${row.key as DeviceKey}`)}</span>
            <span>{t("deviceSplit.visits", { count: f.number(row.sessions) })}</span>
            <span>{t("deviceSplit.conversion", { rate: f.share(row.conversion_rate) })}</span>
        </div>
    );
}

/**
 * The hero device split: a tall segmented bar (one block per device, its share printed inside, a
 * phone / monitor / tablet icon on it) over three device tiles with the big percentage, visits,
 * reach-checkout and conversion. Chart ↔ table toggle for the table view.
 */
export function DeviceSplitCard({ devices, isLoading }: { devices: AudienceBreakdownRow[]; isLoading: boolean }) {
    const t = useTranslations("Analytics.audience");
    const f = useFormatters();
    const [view, setView] = useState<ViewMode>("chart");
    const rows = DEVICE_ORDER.map((key) => devices.find((row) => row.key === key)).filter(
        (row): row is AudienceBreakdownRow => row !== undefined,
    );
    const percents = roundedShares(rows.map((row) => row.sessions));
    const segments: ShareSegment[] = rows.map((row) => ({
        key: row.key,
        label: t(`devices.${row.key as DeviceKey}`),
        value: row.sessions,
        color: DEVICE_COLOR[row.key as DeviceKey],
        icon: DEVICE_ICON[row.key as DeviceKey],
        detail: <DeviceDetail row={row} t={t} />,
    }));

    return (
        <AudienceCard
            title={t("deviceSplit.title")}
            subtitle={t("deviceSplit.subtitle")}
            action={<ViewToggle value={view} onChange={setView} />}
        >
            {isLoading ? (
                <Skeleton className="h-64 w-full rounded-md" />
            ) : view === "table" ? (
                <DeviceTable rows={rows} />
            ) : (
                <div className="flex flex-col gap-5">
                    <ShareBar segments={segments} label={t("deviceSplit.ariaBar")} formatShare={f.percent} />
                    <ul className="grid grid-cols-3 gap-2 sm:gap-3">
                        {rows.map((row, index) => {
                            const key = row.key as DeviceKey;
                            const Icon = DEVICE_ICON[key];
                            return (
                                <li
                                    key={key}
                                    className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-muted/30 p-2.5 sm:p-3"
                                >
                                    <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                                        <span
                                            className="grid size-7 shrink-0 place-items-center rounded-md text-(color:--chart-ink-on-fill) sm:size-8"
                                            style={{ background: DEVICE_COLOR[key] }}
                                        >
                                            <Icon className="size-4" aria-hidden="true" />
                                        </span>
                                        <span className="truncate font-medium text-sm">{t(`devices.${key}`)}</span>
                                    </div>
                                    <span className="font-semibold text-2xl tracking-tight sm:text-3xl">
                                        {f.percent(percents[index] ?? 0)}
                                    </span>
                                    <div className="flex flex-col gap-0.5 text-muted-foreground text-xs">
                                        <span>{t("deviceSplit.visits", { count: f.number(row.sessions) })}</span>
                                        <span className="hidden sm:inline">
                                            {t("deviceSplit.checkout", {
                                                rate: f.share(row.checkout_sessions / Math.max(1, row.sessions)),
                                            })}
                                        </span>
                                        <span className="font-medium text-foreground">
                                            {t("deviceSplit.conversion", { rate: f.share(row.conversion_rate) })}
                                        </span>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </AudienceCard>
    );
}

function DeviceTable({ rows }: { rows: AudienceBreakdownRow[] }) {
    const t = useTranslations("Analytics.audience");
    const f = useFormatters();
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>{t("audience.device")}</TableHead>
                    <TableHead className="text-end">{t("sources.visits")}</TableHead>
                    <TableHead className="text-end">{t("sources.share")}</TableHead>
                    <TableHead className="text-end">{t("sources.conversion")}</TableHead>
                    <TableHead className="text-end">{t("audience.aov")}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((row) => (
                    <TableRow key={row.key}>
                        <TableCell>
                            <span className="flex items-center gap-2">
                                <Swatch color={DEVICE_COLOR[row.key as DeviceKey]} />
                                {t(`devices.${row.key as DeviceKey}`)}
                            </span>
                        </TableCell>
                        <TableCell className="text-end tabular-nums">{f.number(row.sessions)}</TableCell>
                        <TableCell className="text-end tabular-nums">{f.share(row.share)}</TableCell>
                        <TableCell className="text-end tabular-nums">{f.share(row.conversion_rate)}</TableCell>
                        <TableCell className="text-end tabular-nums">{f.money(row.avg_order_value)}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

/** Device share over time (100% stacked area), with a legend that carries each device's latest share. */
export function DeviceTrendCard({ intervals, isLoading }: { intervals: AudienceIntervalPoint[]; isLoading: boolean }) {
    const t = useTranslations("Analytics.audience");
    const f = useFormatters();
    const [view, setView] = useState<ViewMode>("chart");
    const shares = deviceShareSeries(intervals);
    const latest = [...shares].reverse().find((point) => point.sessions > 0);
    const hasData = shares.some((point) => point.sessions > 0);

    return (
        <AudienceCard
            title={t("deviceTrend.title")}
            subtitle={t("deviceTrend.subtitle")}
            action={<ViewToggle value={view} onChange={setView} />}
        >
            {isLoading ? (
                <Skeleton className="h-72 w-full rounded-md" />
            ) : view === "table" ? (
                <ScrollArea className="h-80">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("trendTable.date")}</TableHead>
                                {DEVICE_ORDER.map((device) => (
                                    <TableHead key={device} className="text-end">
                                        {t(`devices.${device}`)}
                                    </TableHead>
                                ))}
                                <TableHead className="text-end">{t("trendTable.visits")}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {shares.map((point) => (
                                <TableRow key={point.date}>
                                    <TableCell className="whitespace-nowrap">{formatDate(point.date, f.locale)}</TableCell>
                                    {DEVICE_ORDER.map((device) => (
                                        <TableCell key={device} className="text-end tabular-nums">
                                            {f.share(point[device])}
                                        </TableCell>
                                    ))}
                                    <TableCell className="text-end tabular-nums">{f.number(point.sessions)}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </ScrollArea>
            ) : (
                <div className="flex flex-col gap-3">
                    <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" aria-label={t("deviceTrend.latest")}>
                        {latest ? <li className="text-muted-foreground text-xs">{t("deviceTrend.latest")}</li> : null}
                        {DEVICE_ORDER.map((device) => (
                            <li key={device} className="flex items-center gap-2">
                                <Swatch color={DEVICE_COLOR[device]} />
                                <span className="text-muted-foreground">{t(`devices.${device}`)}</span>
                                {latest ? <span className="font-semibold tabular-nums">{f.share(latest[device], 0)}</span> : null}
                            </li>
                        ))}
                    </ul>
                    {hasData ? (
                        <DeviceTrendChart points={intervals} />
                    ) : (
                        <div className="grid h-64 place-items-center text-muted-foreground text-sm">{t("empty.title")}</div>
                    )}
                </div>
            )}
        </AudienceCard>
    );
}

/**
 * Guests vs members per device: an overall member / guest proportion bar, then one row per device
 * with each segment's visits, conversion and average order — the comparison owners ask for ("do
 * signed-in phone shoppers buy more?"). It is a table, so it is its own table view.
 */
export function SegmentsCard({
    segments,
    audiences,
    isLoading,
}: {
    segments: AudienceSegmentRow[];
    audiences: AudienceBreakdownRow[];
    isLoading: boolean;
}) {
    const t = useTranslations("Analytics.audience");
    const f = useFormatters();
    const audienceKeys = ["member", "guest"] as const;
    const bar: ShareSegment[] = audienceKeys.map((key) => {
        const row = audiences.find((r) => r.key === key);
        return {
            key,
            label: t(`audience.${key}`),
            value: row?.sessions ?? 0,
            color: AUDIENCE_COLOR[key],
            detail: (
                <div className="flex flex-col gap-0.5">
                    <span className="font-semibold">{t(`audience.${key}`)}</span>
                    <span>{t("deviceSplit.visits", { count: f.number(row?.sessions ?? 0) })}</span>
                    <span>{t("deviceSplit.conversion", { rate: f.share(row?.conversion_rate ?? 0) })}</span>
                </div>
            ),
        };
    });

    return (
        <AudienceCard title={t("audience.title")} subtitle={t("audience.subtitle")}>
            {isLoading ? (
                <Skeleton className="h-64 w-full rounded-md" />
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-2">
                        <ShareBar segments={bar} label={t("audience.title")} formatShare={f.percent} />
                        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                            {audienceKeys.map((key) => {
                                const row = audiences.find((r) => r.key === key);
                                return (
                                    <li key={key} className="flex items-center gap-2">
                                        <Swatch color={AUDIENCE_COLOR[key]} />
                                        <span className="text-muted-foreground">{t(`audience.${key}`)}</span>
                                        <span className="font-semibold tabular-nums">{f.share(row?.share ?? 0)}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                    <ScrollArea horizontal>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead rowSpan={2} className="align-bottom">
                                        {t("audience.device")}
                                    </TableHead>
                                    {audienceKeys.map((key) => (
                                        <TableHead key={key} colSpan={3} className="text-center">
                                            <span className="inline-flex items-center gap-2">
                                                <Swatch color={AUDIENCE_COLOR[key]} />
                                                {t(`audience.${key}`)}
                                            </span>
                                        </TableHead>
                                    ))}
                                </TableRow>
                                <TableRow>
                                    {audienceKeys.flatMap((key) => [
                                        <TableHead key={`${key}-v`} className="text-end">
                                            {t("audience.visits")}
                                        </TableHead>,
                                        <TableHead key={`${key}-c`} className="text-end">
                                            {t("audience.conversion")}
                                        </TableHead>,
                                        <TableHead key={`${key}-a`} className="text-end">
                                            {t("audience.aov")}
                                        </TableHead>,
                                    ])}
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {DEVICE_ORDER.map((device) => {
                                    const Icon = DEVICE_ICON[device];
                                    const member = segments.find((s) => s.device === device && s.audience === "member");
                                    return (
                                        <TableRow key={device}>
                                            <TableCell>
                                                <span className="flex flex-col gap-0.5">
                                                    <span className="flex items-center gap-2 font-medium">
                                                        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                                                        {t(`devices.${device}`)}
                                                    </span>
                                                    <span className="text-muted-foreground text-xs">
                                                        {t("audience.memberShareOfDevice", {
                                                            rate: f.share(member?.device_share ?? 0, 0),
                                                        })}
                                                    </span>
                                                </span>
                                            </TableCell>
                                            {audienceKeys.flatMap((key) => {
                                                const s = segments.find((row) => row.device === device && row.audience === key);
                                                return [
                                                    <TableCell key={`${key}-v`} className="text-end tabular-nums">
                                                        {f.number(s?.sessions ?? 0)}
                                                    </TableCell>,
                                                    <TableCell key={`${key}-c`} className="text-end font-medium tabular-nums">
                                                        {f.share(s?.conversion_rate ?? 0)}
                                                    </TableCell>,
                                                    <TableCell
                                                        key={`${key}-a`}
                                                        className="whitespace-nowrap text-end tabular-nums"
                                                    >
                                                        {s && s.orders > 0 ? f.money(s.avg_order_value) : "—"}
                                                    </TableCell>,
                                                ];
                                            })}
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </ScrollArea>
                </div>
            )}
        </AudienceCard>
    );
}

/** New vs returning: a proportion bar plus each side's share, visits and conversion. */
export function VisitorTypeCard({ rows, isLoading }: { rows: AudienceBreakdownRow[]; isLoading: boolean }) {
    const t = useTranslations("Analytics.audience");
    const f = useFormatters();
    const keys = ["new", "returning"] as const;
    const segments: ShareSegment[] = keys.map((key) => {
        const row = rows.find((r) => r.key === key);
        return {
            key,
            label: t(`visitorType.${key}`),
            value: row?.sessions ?? 0,
            color: VISITOR_COLOR[key],
            detail: (
                <div className="flex flex-col gap-0.5">
                    <span className="font-semibold">{t(`visitorType.${key}`)}</span>
                    <span>{t("deviceSplit.visits", { count: f.number(row?.sessions ?? 0) })}</span>
                </div>
            ),
        };
    });
    return (
        <AudienceCard title={t("visitorType.title")} subtitle={t("visitorType.subtitle")}>
            {isLoading ? (
                <Skeleton className="h-48 w-full rounded-md" />
            ) : (
                <div className="flex flex-col gap-5">
                    <ShareBar segments={segments} label={t("visitorType.title")} formatShare={f.percent} />
                    <dl className="grid grid-cols-2 gap-3">
                        {keys.map((key) => {
                            const row = rows.find((r) => r.key === key);
                            return (
                                <div key={key} className="flex flex-col gap-1 rounded-lg border border-border bg-muted/30 p-3">
                                    <dt className="flex items-center gap-2 text-muted-foreground text-sm">
                                        <Swatch color={VISITOR_COLOR[key]} />
                                        {t(`visitorType.${key}`)}
                                    </dt>
                                    <dd className="font-semibold text-2xl tracking-tight">{f.share(row?.share ?? 0, 0)}</dd>
                                    <dd className="text-muted-foreground text-xs">
                                        {t("breakdowns.sessions", {
                                            count: f.number(row?.sessions ?? 0),
                                            rate: f.share(row?.conversion_rate ?? 0),
                                        })}
                                    </dd>
                                </div>
                            );
                        })}
                    </dl>
                </div>
            )}
        </AudienceCard>
    );
}

/**
 * One breakdown (OS, browser, screen, language, source category) as ranked bars. `labelFor` turns a
 * key into its display name; unknown keys fall back to the key itself.
 */
export function BreakdownCard({
    title,
    rows,
    isLoading,
    labelFor,
    iconFor,
}: {
    title: string;
    rows: AudienceBreakdownRow[];
    isLoading: boolean;
    labelFor: (key: string) => string;
    iconFor?: (key: string) => RankedRow["icon"];
}) {
    const t = useTranslations("Analytics.audience");
    const f = useFormatters();
    const ranked: RankedRow[] = rows
        .filter((row) => row.sessions > 0)
        .map((row) => ({
            key: row.key,
            label: labelFor(row.key),
            share: row.share,
            icon: iconFor?.(row.key),
            detail: (
                <div className="flex flex-col gap-0.5">
                    <span className="font-semibold">{labelFor(row.key)}</span>
                    <span>{t("breakdowns.sessions", { count: f.number(row.sessions), rate: f.share(row.conversion_rate) })}</span>
                </div>
            ),
        }));
    return (
        <AudienceCard title={title}>
            {isLoading ? (
                <Skeleton className="h-48 w-full rounded-md" />
            ) : (
                <RankedBars rows={ranked} formatShare={(share) => f.share(share)} emptyLabel={t("empty.title")} />
            )}
        </AudienceCard>
    );
}

/** Translate a dimension key with a fallback to the raw key (open dimensions such as languages). */
export function translateKey(t: T, namespace: "os" | "browser" | "screen" | "language" | "source" | "sourceNames", key: string) {
    const id = `${namespace}.${key}` as Parameters<T>[0];
    return t.has(id) ? t(id) : key;
}
