"use client";

import { Meter } from "@base-ui/react/meter";
import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Star } from "#/icons";
import { formatMoney, formatNumber, formatPercent, moneyUnit } from "#/lib/format";
import { cn } from "#/lib/utils";

import { CellStack, isBlank, MutedEmpty } from "./shared";
import { meterTone, type MeterTone } from "./tones";

export interface DataGridCellMoneyProps {
    /** Stored BASE-minor amount. */
    value: number | null | undefined;
    locale: Locale;
    /** 500 digits when the amount is the row's anchor or key figure (an order total). Default 400. */
    anchor?: boolean;
    /** `inline` (default): digits then the muted unit. `header`: bare digits; the column header names the unit once. */
    unit?: "inline" | "header";
    /** A mixed-sign column (net, adjustments): negative digits turn `text-danger`. Off for all-refund columns. */
    signed?: boolean;
    /** Struck-through old price (BASE-minor); the discount percent follows it on the second line. */
    compareAt?: number | null;
    /** A fact for the second line («۳ قلم»). Ignored when `compareAt` shows a discount. */
    secondary?: ReactNode;
    className?: string;
}

/**
 * Kind 6, the amount (v2): digits in `tabular-nums` foreground, the unit muted 400 after them, zero
 * all muted. Never green; red only for a negative in a mixed-sign column.
 */
export function DataGridCellMoney({
    value,
    locale,
    anchor = false,
    unit = "inline",
    signed = false,
    compareAt,
    secondary,
    className,
}: DataGridCellMoneyProps) {
    if (value === null || value === undefined) return <MutedEmpty />;
    const zero = value === 0;
    const negative = value < 0 && signed;
    const digits = formatMoney(value, locale, { withSymbol: false });
    const { label, position } = moneyUnit(locale);
    const unitNode =
        unit === "inline" && label ? (
            <span className={cn("font-normal text-muted-foreground", position === "start" ? "me-1" : "ms-1")}>{label}</span>
        ) : null;
    const primary = (
        <span
            title={formatMoney(value, locale)}
            className={cn(
                "truncate text-ui tabular-nums",
                zero ? "font-normal text-muted-foreground" : "text-foreground",
                anchor && !zero ? "font-medium" : "font-normal",
                className,
            )}
        >
            {position === "start" ? unitNode : null}
            <span className={cn(negative && "text-danger")}>{digits}</span>
            {position === "end" ? unitNode : null}
        </span>
    );
    const discounted = compareAt !== null && compareAt !== undefined && compareAt > value && compareAt > 0;
    if (discounted) {
        const percent = Math.round(((compareAt - value) / compareAt) * 100);
        return (
            <CellStack
                primary={primary}
                secondary={
                    /**
                     * Two flex items, not two inline spans: adjacent digit runs otherwise merge into one LTR
                     * bidi run under RTL, which puts the percent on the wrong side of the price and swallows the gap.
                     */
                    <span className="inline-flex max-w-full items-baseline gap-1.5">
                        <span className="truncate line-through">{formatMoney(compareAt, locale, { withSymbol: false })}</span>
                        <span className="shrink-0 font-medium text-foreground">{formatPercent(percent, locale, 0)}</span>
                    </span>
                }
            />
        );
    }
    if (secondary === undefined || secondary === null) return primary;
    return <CellStack primary={primary} secondary={secondary} />;
}
DataGridCellMoney.displayName = "DataGridCellMoney";

export interface DataGridCellCountProps {
    value: number | null | undefined;
    locale: Locale;
    /** 500 foreground when above zero and the count is the column's point (default). `false`: 400. */
    emphasis?: boolean;
    /** A muted unit after the number («موجود», «قلم»). */
    unit?: string;
    /** Attention text (attempts above 1). Counts as the row's attention accent. */
    tone?: "warning" | "danger";
    /** Blank instead of «۰» where zero is the column's norm (restraint rule 7). */
    blankWhenZero?: boolean;
}

/** Kind 7, the count: plain `tabular-nums` text (never a pill, never violet); zero is a muted «۰». */
export function DataGridCellCount({ value, locale, emphasis = true, unit, tone, blankWhenZero = false }: DataGridCellCountProps) {
    if (value === null || value === undefined) return <MutedEmpty />;
    if (value === 0 && blankWhenZero) return null;
    const zero = value === 0;
    return (
        <span
            className={cn(
                "truncate text-ui tabular-nums",
                zero && "text-muted-foreground",
                !zero && (tone === "warning" ? "text-warning" : tone === "danger" ? "text-danger" : "text-foreground"),
                !zero && emphasis && "font-medium",
            )}
        >
            {formatNumber(value, locale)}
            {unit ? <span className="ms-1 font-normal text-muted-foreground">{unit}</span> : null}
        </span>
    );
}
DataGridCellCount.displayName = "DataGridCellCount";

const METER_FILL: Record<MeterTone, string> = {
    neutral: "bg-control",
    warning: "bg-warning-dot",
    danger: "bg-danger-dot",
};

export interface DataGridCellMeterProps {
    value: number;
    /** The cap. `null` renders the count over the muted «بدون سقف», with no bar (never «۰ / ∞»). */
    max: number | null;
    locale: Locale;
    /** Keep the fill neutral at every level (a share bar, a deal's sold count). */
    neutral?: boolean;
    /** A muted fact appended to the top line («· ۳ در ۷ روز»). */
    note?: ReactNode;
}

/**
 * Kind 7, the meter: «۱۲ از ۵۰» over a Base UI `Meter` with a 4px neutral track; the fill is
 * `bg-control` below 80%, warning from 80%, danger at the cap. Never `bg-primary`.
 */
export function DataGridCellMeter({ value, max, locale, neutral = false, note }: DataGridCellMeterProps) {
    const t = useTranslations("DataGrid.cells");
    /** An unused count recedes (a muted «۰»), as in the count cell. */
    const used = (
        <span className={value === 0 ? "text-muted-foreground" : "font-medium text-foreground"}>
            {formatNumber(value, locale)}
        </span>
    );
    const noteNode = note ? <span className="ms-1 truncate text-muted-foreground">{note}</span> : null;
    if (max === null || max <= 0) {
        return (
            <CellStack
                primary={
                    <span className="flex min-w-0 items-baseline text-ui tabular-nums">
                        {used}
                        {noteNode}
                    </span>
                }
                secondary={t("uncapped")}
            />
        );
    }
    const tone = neutral ? "neutral" : meterTone(value, max);
    const outOf = t("outOf", { max: formatNumber(max, locale) });
    return (
        <Meter.Root
            value={Math.min(value, max)}
            min={0}
            max={max}
            aria-valuetext={`${formatNumber(value, locale)} ${outOf}`}
            data-tone={tone}
            className="flex min-w-0 flex-col gap-1.5"
        >
            <span className="flex min-w-0 items-baseline gap-1 text-ui tabular-nums">
                {used}
                <span className="text-muted-foreground">{outOf}</span>
                {noteNode}
            </span>
            <Meter.Track className="block h-1 w-full max-w-24 overflow-hidden rounded-full bg-muted">
                <Meter.Indicator className={cn("block h-full rounded-full", METER_FILL[tone])} />
            </Meter.Track>
        </Meter.Root>
    );
}
DataGridCellMeter.displayName = "DataGridCellMeter";

export interface DataGridCellRatingProps {
    value: number | null | undefined;
    locale: Locale;
    max?: number;
}

/**
 * Kind 11, the rating: five 12px stars (filled `fill-warning-dot`, empty `fill-muted`), no digit; an
 * sr-only «۴ از ۵» and the `title` carry the value. Counts as one accent.
 */
export function DataGridCellRating({ value, locale, max = 5 }: DataGridCellRatingProps) {
    const t = useTranslations("DataGrid.cells");
    if (isBlank(value)) return <MutedEmpty />;
    const filled = Math.max(0, Math.min(max, Math.round(value)));
    const text = t("rating", { value: formatNumber(filled, locale), max: formatNumber(max, locale) });
    return (
        <span className="inline-flex items-center gap-0.5" title={text}>
            {Array.from({ length: max }, (_, index) => (
                <Star
                    // oxlint-disable-next-line react/no-array-index-key -- fixed-length star row; position is the identity
                    key={index}
                    data-filled={index < filled ? "" : undefined}
                    className={cn("size-3", index < filled ? "fill-warning-dot text-warning-dot" : "fill-muted text-muted")}
                    aria-hidden="true"
                />
            ))}
            <span className="sr-only">{text}</span>
        </span>
    );
}
DataGridCellRating.displayName = "DataGridCellRating";
