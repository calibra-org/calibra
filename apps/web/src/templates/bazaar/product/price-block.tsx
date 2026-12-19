"use client";

import { useLocale, useTranslations } from "next-intl";

import { useMoney } from "#/components/money";
import { discountPercent, formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { badgeClasses } from "../ui/styles";

const SIZE = {
    sm: { price: "text-price-sm", old: "text-caption" },
    md: { price: "text-price", old: "text-caption" },
    lg: { price: "text-price-lg", old: "text-body-sm" },
} as const;

/**
 * The discount pill (`٪۲۳`): the one "on sale" indicator, never paired with a second "sale" badge.
 * `null`/0 renders nothing.
 */
export function DiscountBadge({ percent, className }: { percent: number | null | undefined; className?: string }) {
    const locale = useLocale();
    const t = useTranslations("bazaar.common");
    if (!percent || percent <= 0) return null;
    return (
        <span className={badgeClasses({ tone: "sale", className })}>
            {t("percentOff", { percent: formatNumber(percent, locale) })}
        </span>
    );
}

/**
 * A price exactly as the API sent it (minor units, formatted through the shop's currency config —
 * one formatting path with the default template). On sale: the struck regular price and the
 * discount pill above the current price (`stacked`) or beside it (`inline`). Sold out: a muted
 * "unavailable" instead of a price. The currency label is set in caption size after the number.
 */
export function PriceBlock({
    effective,
    regular,
    onSale,
    soldOut = false,
    size = "md",
    layout = "stacked",
    align = "end",
    reserveWas = false,
    readable = false,
    className,
}: {
    effective: number | null | undefined;
    regular: number | null | undefined;
    onSale: boolean;
    soldOut?: boolean;
    size?: "sm" | "md" | "lg";
    layout?: "stacked" | "inline";
    /** Where the block hugs: `end` (cards, the reference layout) or `start`. */
    align?: "start" | "end";
    /**
     * Keep the struck-price row's height even when there is no sale (stacked layout), so prices in
     * a row of cards sit on one line whether or not their neighbours are discounted.
     */
    reserveWas?: boolean;
    /**
     * The blog's reading scale, where nothing is set under 13px: the currency label, the struck
     * price and the discount pill step up to `text-meta`.
     */
    readable?: boolean;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const { number, config } = useMoney();
    const sizes = readable ? { price: SIZE[size].price, old: "text-meta" } : SIZE[size];

    if (soldOut || effective === null || effective === undefined) {
        return <p className={cn("font-bold text-muted-foreground", sizes.price, className)}>{t("soldOut")}</p>;
    }

    const percent = onSale ? discountPercent(regular, effective) : null;
    const symbolFirst = config.position === "left" || config.position === "left_space";
    const symbol = (
        <span className={cn("font-medium text-muted-foreground", readable ? "text-meta" : "text-caption")}>{config.symbol}</span>
    );
    const current = (
        <span className={cn("inline-flex items-baseline gap-1 font-bold text-foreground tabular-nums", sizes.price)}>
            {symbolFirst ? symbol : null}
            <span>{number(effective)}</span>
            {symbolFirst ? null : symbol}
        </span>
    );
    const was =
        percent !== null && regular ? (
            <span className="inline-flex items-center gap-1.5">
                <del className={cn("text-muted-foreground tabular-nums", sizes.old)}>
                    <span className="sr-only">{t("regularPrice")} </span>
                    {number(regular)}
                </del>
                <DiscountBadge percent={percent} className={readable ? "h-6 px-2 text-meta" : undefined} />
            </span>
        ) : null;

    if (layout === "inline") {
        return (
            <div className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-0.5", align === "end" && "justify-end", className)}>
                {current}
                {was}
            </div>
        );
    }
    return (
        <div className={cn("flex flex-col gap-0.5", align === "end" ? "items-end" : "items-start", className)}>
            {current}
            {was ? <span className="flex min-h-5 items-center">{was}</span> : null}
            {!was && reserveWas ? <span aria-hidden="true" className="min-h-5" /> : null}
        </div>
    );
}
