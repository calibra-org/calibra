"use client";

import { cn } from "@calibra/shared";
import { useLocale, useTranslations } from "next-intl";
import { createContext, type ReactNode, useCallback, useContext } from "react";

import { discountPercent, FALLBACK_MONEY_CONFIG, formatNumber, formatPrice, type MoneyFormatConfig } from "#/lib/format";

const MoneyContext = createContext<MoneyFormatConfig>(FALLBACK_MONEY_CONFIG);

/** Provides the shop's display-currency config (from `GET /currency`) to every price below it. */
export function MoneyProvider({ config, children }: { config: MoneyFormatConfig; children: ReactNode }) {
    return <MoneyContext.Provider value={config}>{children}</MoneyContext.Provider>;
}

/** A formatter bound to the shop's currency and the active locale. Display only — never arithmetic. */
export function useMoney(): { format: (value: number | null | undefined) => string; config: MoneyFormatConfig } {
    const config = useContext(MoneyContext);
    const locale = useLocale();
    const format = useCallback((value: number | null | undefined) => formatPrice(value, config, locale), [config, locale]);
    return { format, config };
}

/** One formatted amount. */
export function Price({ value, className }: { value: number | null | undefined; className?: string }) {
    const { format } = useMoney();
    return <span className={cn("tabular-nums", className)}>{format(value)}</span>;
}

/**
 * Current price with the struck-through regular price and a discount badge when on sale. Uses the
 * API's `effective_price` / `regular_price` / `on_sale` as-is.
 */
export function PriceBlock({
    effective,
    regular,
    onSale,
    size = "md",
    className,
}: {
    effective: number | null | undefined;
    regular: number | null | undefined;
    onSale: boolean;
    size?: "sm" | "md" | "lg";
    className?: string;
}) {
    const t = useTranslations("product");
    const locale = useLocale();
    const { format } = useMoney();
    const percent = onSale ? discountPercent(regular, effective) : null;
    const big = size === "lg" ? "text-2xl sm:text-3xl" : size === "md" ? "text-base" : "text-sm";
    return (
        <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
            <span className={cn("font-extrabold tabular-nums text-foreground", big)}>{format(effective)}</span>
            {percent !== null ? (
                <>
                    <del className="text-xs text-muted-foreground tabular-nums">{format(regular)}</del>
                    <span className="rounded-full bg-danger px-2 py-0.5 text-xs font-bold text-accent-foreground">
                        {t("off", { percent: formatNumber(percent, locale) })}
                    </span>
                </>
            ) : null}
        </div>
    );
}
