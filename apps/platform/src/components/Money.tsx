"use client";

import { useLocale } from "next-intl";

import { formatMoneyCompact, formatMoneyIn } from "#/lib/format";
import { cn } from "#/lib/utils";

export interface MoneyProps {
    /** Stored minor units (Rial unless `currency` says otherwise). */
    value: number;
    /** Stored currency code; IRR / IRT render as toman, anything else keeps its code. */
    currency?: string;
    /** Compact magnitude (`۴٫۸ میلیارد تومان`) with the exact amount in the native tooltip. */
    compact?: boolean;
    className?: string;
}

/**
 * The console's one money presentation: toman, Persian digits under `fa`, tabular figures, never
 * wrapping. Exact by default; `compact` for tight spots (KPI tiles, 30-day revenue columns), where
 * the exact figure stays one hover away via `title`.
 */
export function Money({ value, currency = "IRR", compact = false, className }: MoneyProps) {
    const locale = useLocale();
    const exact = formatMoneyIn(value, locale, currency);
    return (
        <span className={cn("whitespace-nowrap tabular-nums", className)} title={compact ? exact : undefined}>
            {compact ? formatMoneyCompact(value, locale, currency) : exact}
        </span>
    );
}
