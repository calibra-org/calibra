"use client";

import { cn } from "@calibra/shared";
import { formatMoney } from "@calibra/shared/money";
import { useLocale, useTranslations } from "next-intl";
import { createContext, type ReactNode, useCallback, useContext } from "react";

import { discountPercent, FALLBACK_MONEY_CONFIG, formatNumber, formatPrice, type MoneyFormatConfig } from "#/lib/format";

const MoneyContext = createContext<MoneyFormatConfig>(FALLBACK_MONEY_CONFIG);

/** Provides the shop's display-currency config (from `GET /currency`, labelled for the locale) to every price below it. */
export function MoneyProvider({ config, children }: { config: MoneyFormatConfig; children: ReactNode }) {
    return <MoneyContext.Provider value={config}>{children}</MoneyContext.Provider>;
}

/** A formatter bound to the shop's currency and the active locale. Display only — never arithmetic. */
export function useMoney(): {
    format: (value: number | null | undefined) => string;
    number: (value: number) => string;
    config: MoneyFormatConfig;
} {
    const config = useContext(MoneyContext);
    const locale = useLocale();
    const format = useCallback((value: number | null | undefined) => formatPrice(value, config, locale), [config, locale]);
    const number = useCallback(
        (value: number) => formatMoney(value, config, { locale: locale === "fa" ? "fa" : "en", withSymbol: false }),
        [config, locale],
    );
    return { format, number, config };
}

/**
 * One formatted amount. `split` sets the currency label smaller and quieter than the number — the
 * reading order follows the shop's symbol position and the page direction.
 */
export function Price({
    value,
    className,
    split = false,
    symbolClassName,
}: {
    value: number | null | undefined;
    className?: string;
    split?: boolean;
    symbolClassName?: string;
}) {
    const { format, number, config } = useMoney();
    if (value === null || value === undefined) return null;
    if (!split) return <span className={cn("tabular-nums", className)}>{format(value)}</span>;
    const symbolFirst = config.position === "left" || config.position === "left_space";
    const symbol = (
        <span className={cn("text-[0.72em] font-medium text-muted-foreground", symbolClassName)}>{config.symbol}</span>
    );
    return (
        <span className={cn("inline-flex items-baseline gap-1 tabular-nums", className)}>
            {symbolFirst ? symbol : null}
            <span>{number(value)}</span>
            {symbolFirst ? null : symbol}
        </span>
    );
}

/** The discount chip: one indicator for "on sale" — never a second "Sale" badge next to it. */
export function DiscountChip({ percent, className }: { percent: number; className?: string }) {
    const t = useTranslations("product");
    const locale = useLocale();
    return (
        <span
            className={cn(
                "inline-flex h-5 shrink-0 items-center rounded-full bg-sale px-2 text-2xs font-bold whitespace-nowrap text-sale-foreground tabular-nums",
                className,
            )}
        >
            {t("off", { percent: formatNumber(percent, locale) })}
        </span>
    );
}

/**
 * Current price with the struck-through regular price and the discount chip when on sale. Uses the
 * API's `effective_price` / `regular_price` / `on_sale` as-is. `reserve` keeps the sale row's height
 * even without a sale, so price rows line up across a product grid.
 */
export function PriceBlock({
    effective,
    regular,
    onSale,
    size = "md",
    reserve = false,
    className,
}: {
    effective: number | null | undefined;
    regular: number | null | undefined;
    onSale: boolean;
    size?: "sm" | "md" | "lg";
    reserve?: boolean;
    className?: string;
}) {
    const { number } = useMoney();
    const t = useTranslations("product");
    const percent = onSale ? discountPercent(regular, effective) : null;
    const big = size === "lg" ? "text-2xl sm:text-[1.75rem]" : size === "md" ? "text-lg" : "text-[0.95rem]";
    return (
        <div className={cn("flex flex-col gap-1", className)}>
            {percent !== null && regular ? (
                <div className="flex min-h-5 items-center gap-2">
                    <DiscountChip percent={percent} />
                    <del className="truncate text-xs text-muted-foreground tabular-nums">
                        <span className="sr-only">{t("regularPrice")} </span>
                        {number(regular)}
                    </del>
                </div>
            ) : reserve ? (
                <div aria-hidden="true" className="min-h-5" />
            ) : null}
            <Price value={effective} split className={cn("font-extrabold tracking-tight text-foreground", big)} />
        </div>
    );
}
