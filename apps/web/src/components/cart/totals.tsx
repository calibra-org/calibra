"use client";

import { cn } from "@calibra/shared";
import { useTranslations } from "next-intl";

import { Price } from "#/components/money";
import { totalRows, type TotalsLike } from "#/lib/cart";

/**
 * The totals box: the API's computed numbers, labelled — never re-added client-side. When no shipping
 * rate is chosen yet, the shipping row says so instead of showing a misleading zero; a free rate
 * reads "Free".
 */
export function Totals({
    totals,
    shippingKnown,
    showShipping = true,
}: {
    totals: TotalsLike;
    shippingKnown: boolean;
    showShipping?: boolean;
}) {
    const t = useTranslations("cart");
    const rows = totalRows(totals, { showShipping });
    return (
        <dl className="space-y-2.5 text-sm">
            {rows.map((row) => {
                const total = row.key === "total";
                let value;
                if (row.key === "shipping" && !shippingKnown) {
                    value = <span className="text-xs text-muted-foreground">{t("shippingAtCheckout")}</span>;
                } else if (row.key === "shipping" && row.amount === 0) {
                    value = <span className="font-semibold text-success-ink">{t("free")}</span>;
                } else if (row.key === "discount") {
                    /** Formatted as a positive amount with a minus sign, so it rounds exactly like "you save". */
                    value = (
                        <span className="font-semibold">
                            −<Price value={-row.amount} />
                        </span>
                    );
                } else {
                    value = <Price value={row.amount} split={total} className={cn(total && "text-lg font-extrabold")} />;
                }
                return (
                    <div
                        key={row.key}
                        className={cn("flex items-baseline justify-between gap-4", total && "mt-1 border-t border-border pt-3.5")}
                    >
                        <dt className={total ? "font-bold text-foreground" : "text-muted-foreground"}>{t(row.key)}</dt>
                        <dd className={cn("tabular-nums", row.key === "discount" ? "text-success-ink" : "text-foreground")}>
                            {value}
                        </dd>
                    </div>
                );
            })}
        </dl>
    );
}
