"use client";

import { useLocale } from "next-intl";

import { formatMoneyCompact, formatMoneyIn, formatMoneyZero } from "#/lib/format";
import { cn } from "#/lib/utils";

export interface MoneyProps {
    /** Stored minor units (Rial unless `currency` says otherwise). */
    value: number;
    /** Stored currency code; IRR / IRT render as toman, anything else keeps its code. */
    currency?: string;
    /** Compact magnitude (`۴٫۸ میلیارد تومان`) with the exact amount in the native tooltip. */
    compact?: boolean;
    /** Render as a deduction (discount line): the minus stays glued to the number under RTL. */
    negative?: boolean;
    className?: string;
}

/**
 * The console's one money presentation: toman, Persian digits under `fa`, tabular figures, never
 * wrapping. Exact by default; `compact` for tight spots (KPI tiles, 30-day revenue columns), where
 * the exact figure stays one hover away via `title`. Zero renders muted and spelled out under `fa`
 * (see {@link formatMoneyZero}) so an empty amount never competes with real ones.
 */
export function Money({ value, currency = "IRR", compact = false, negative = false, className }: MoneyProps) {
    const locale = useLocale();
    if (value === 0) {
        return (
            <span data-zero="" className={cn("whitespace-nowrap font-normal text-muted-foreground", className)}>
                {formatMoneyZero(locale, currency)}
            </span>
        );
    }
    const exact = formatMoneyIn(Math.abs(value), locale, currency);
    const text = compact ? formatMoneyCompact(Math.abs(value), locale, currency) : exact;
    const sign = negative || value < 0;
    if (!sign) {
        return (
            <span className={cn("whitespace-nowrap tabular-nums", className)} title={compact ? exact : undefined}>
                {text}
            </span>
        );
    }
    const cut = text.lastIndexOf(" ");
    return (
        <span className={cn("whitespace-nowrap tabular-nums", className)} title={compact ? `−${exact}` : undefined}>
            <bdi dir="ltr">−{text.slice(0, cut)}</bdi>
            {text.slice(cut)}
        </span>
    );
}
