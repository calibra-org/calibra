import { useTranslations } from "next-intl";

import { totalRows, type TotalsLike } from "#/lib/cart";
import { cn } from "#/templates/bazaar/lib/cn";

import { Amount } from "../ui/amount";

/**
 * A totals box listing the API's computed numbers (`totalRows`), never re-added here: subtotal,
 * discount (as a positive amount with a minus), shipping ("free" at zero), tax, and the grand total
 * set larger with the currency label split off.
 */
export function TotalsList({
    totals,
    showShipping = true,
    className,
}: {
    totals: TotalsLike;
    showShipping?: boolean;
    className?: string;
}) {
    const t = useTranslations("cart");
    const rows = totalRows(totals, { showShipping });
    return (
        <dl className={cn("flex flex-col gap-2.5 text-body", className)}>
            {rows.map((row) => {
                const total = row.key === "total";
                let value;
                if (row.key === "shipping" && row.amount === 0) {
                    value = <span className="font-bold text-success-ink">{t("free")}</span>;
                } else if (row.key === "discount") {
                    value = <Amount value={-row.amount} negative className="font-bold text-sale-ink" />;
                } else {
                    value = (
                        <Amount
                            value={row.amount}
                            split={total}
                            className={total ? "text-price font-bold text-foreground" : "font-medium text-foreground"}
                        />
                    );
                }
                return (
                    <div
                        key={row.key}
                        className={cn("flex items-baseline justify-between gap-4", total && "mt-1 border-t border-divider pt-3")}
                    >
                        <dt className={total ? "font-bold text-foreground" : "text-muted-foreground"}>{t(row.key)}</dt>
                        <dd>{value}</dd>
                    </div>
                );
            })}
        </dl>
    );
}
