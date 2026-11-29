"use client";

import { useMoney } from "#/components/money";
import { cn } from "#/templates/bazaar/lib/cn";

const SIZE = {
    sm: "text-price-sm",
    md: "text-price",
    lg: "text-price-lg",
} as const;

/**
 * One money amount as the API sent it (minor units through the shop's currency config), the number
 * in the price scale and the currency label in caption size after it (or before it when the shop
 * puts its symbol first). For totals, summary rows and line prices; product prices with a struck
 * regular price use `PriceBlock`. `sign="minus"` prefixes a discount with a real minus sign.
 */
export function Amount({
    value,
    size = "md",
    sign,
    className,
}: {
    value: number;
    size?: keyof typeof SIZE;
    sign?: "minus";
    className?: string;
}) {
    const { number, config } = useMoney();
    const symbolFirst = config.position === "left" || config.position === "left_space";
    const symbol = <span className="text-caption font-medium text-muted-foreground">{config.symbol}</span>;
    return (
        <span className={cn("inline-flex items-baseline gap-1 font-bold tabular-nums", SIZE[size], className)}>
            {symbolFirst ? symbol : null}
            <span>
                {sign === "minus" ? "−" : null}
                {number(value)}
            </span>
            {symbolFirst ? null : symbol}
        </span>
    );
}
