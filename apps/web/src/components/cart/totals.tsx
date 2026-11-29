"use client";

import { cn } from "@calibra/shared";
import { useTranslations } from "next-intl";

import { Price } from "#/components/money";
import { totalRows, type TotalsLike } from "#/lib/cart";

/**
 * The totals box: the API's computed numbers, labelled — never re-added client-side. When no shipping
 * rate is chosen yet, the shipping row says "calculated at checkout" instead of a misleading zero.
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
        <dl className="space-y-3 text-sm">
            {rows.map((row) => {
                const total = row.key === "total";
                return (
                    <div
                        key={row.key}
                        className={cn(
                            "flex items-center justify-between gap-4",
                            total && "border-t border-border pt-3 text-base font-extrabold",
                        )}
                    >
                        <dt className={total ? "text-foreground" : "text-muted-foreground"}>{t(row.key)}</dt>
                        <dd className={cn("tabular-nums", row.key === "discount" ? "text-success" : "text-foreground")}>
                            {row.key === "shipping" && !shippingKnown ? (
                                <span className="text-xs text-muted-foreground">{t("shippingAtCheckout")}</span>
                            ) : (
                                <Price value={row.amount} />
                            )}
                        </dd>
                    </div>
                );
            })}
        </dl>
    );
}
