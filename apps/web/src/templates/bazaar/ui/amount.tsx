"use client";

import { useMoney } from "#/components/money";
import { cn } from "#/templates/bazaar/lib/cn";

/**
 * One formatted money amount (minor units from the API, through the shop's currency config — the
 * same formatting path as `PriceBlock`). `split` sets the currency label in caption size after (or
 * before, per the shop's symbol position) the number; plain mode prints the full formatted string.
 * Display only: never pass it a value the client computed.
 */
export function Amount({
    value,
    split = false,
    negative = false,
    className,
}: {
    value: number | null | undefined;
    split?: boolean;
    /** Prefix a minus sign (discounts, refunds) while formatting the positive amount. */
    negative?: boolean;
    className?: string;
}) {
    const { format, number, config } = useMoney();
    if (value === null || value === undefined) return null;
    const sign = negative ? "−" : null;
    if (!split) {
        return (
            <span className={cn("tabular-nums", className)}>
                {sign}
                {format(value)}
            </span>
        );
    }
    const symbolFirst = config.position === "left" || config.position === "left_space";
    const symbol = <span className="text-caption font-medium text-muted-foreground">{config.symbol}</span>;
    return (
        <span className={cn("inline-flex items-baseline gap-1 tabular-nums", className)}>
            {symbolFirst ? symbol : null}
            <span>
                {sign}
                {number(value)}
            </span>
            {symbolFirst ? null : symbol}
        </span>
    );
}
