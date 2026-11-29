"use client";

import { useMoney } from "#/components/money";
import { cn } from "#/templates/bazaar/lib/cn";

const SIZE = {
    sm: "text-price-sm font-bold",
    md: "text-price font-bold",
    lg: "text-price-lg font-bold",
} as const;

/**
 * One money amount as the API sent it (minor units through the shop's currency config — the same
 * formatting path as `PriceBlock`). With a `size` (totals, summary rows, line prices) or `split`, the
 * number sits in the price scale with the currency label in caption size after it (or before it when
 * the shop puts its symbol first); without either it prints the plain formatted string (invoices,
 * inline copy). `negative` prefixes a real minus sign (discounts, refunds). Display only: never pass
 * it a value the client computed. Product prices with a struck regular price use `PriceBlock`.
 */
export function Amount({
    value,
    size,
    split = false,
    negative = false,
    className,
}: {
    value: number | null | undefined;
    size?: keyof typeof SIZE;
    split?: boolean;
    negative?: boolean;
    className?: string;
}) {
    const { format, number, config } = useMoney();
    if (value === null || value === undefined) return null;
    const sign = negative ? "−" : null;
    if (!split && size === undefined) {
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
        <span className={cn("inline-flex items-baseline gap-1 tabular-nums", size ? SIZE[size] : undefined, className)}>
            {symbolFirst ? symbol : null}
            <span>
                {sign}
                {number(value)}
            </span>
            {symbolFirst ? null : symbol}
        </span>
    );
}
