"use client";

import { useLocale, useTranslations } from "next-intl";

import { cartItemCount, totalRows } from "#/lib/cart";
import type { Cart } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Amount } from "../ui/amount";

/**
 * The money rows of a cart or checkout summary, straight from the API's totals (never re-added):
 * items price with the unit count, the discount as "your savings" in green, shipping ("calculated at
 * checkout" until a rate is chosen, "free" at zero), VAT, then the payable total. `shippingKnown`
 * turns the shipping row from a hint into an amount.
 */
export function SummaryRows({
    cart,
    shippingKnown,
    shippingNote,
    className,
}: {
    cart: Cart;
    shippingKnown: boolean;
    /** What the shipping row says while no rate is chosen (default: "calculated at checkout"). */
    shippingNote?: string;
    className?: string;
}) {
    const t = useTranslations("cart");
    const tb = useTranslations("bazaar.cart");
    const locale = useLocale();
    const count = cartItemCount(cart);
    const rows = totalRows(cart.totals, { showShipping: cart.totals.needs_shipping });
    return (
        <dl className={cn("space-y-3 text-body", className)}>
            {rows.map((row) => {
                if (row.key === "total") {
                    return (
                        <div key={row.key} className="flex items-baseline justify-between gap-4 border-t border-divider pt-3">
                            <dt className="font-bold text-foreground">{tb("payable")}</dt>
                            <dd>
                                <Amount value={row.amount} size="lg" className="text-foreground" />
                            </dd>
                        </div>
                    );
                }
                let label = t(row.key);
                let value = <Amount value={row.amount} size="sm" className="text-foreground" />;
                if (row.key === "subtotal") label = tb("itemsPrice", { count, formatted: formatNumber(count, locale) });
                if (row.key === "discount") {
                    label = tb("savings");
                    value = <Amount value={-row.amount} negative size="sm" className="text-success-ink" />;
                }
                if (row.key === "shipping" && !shippingKnown) {
                    value = <span className="text-body-sm text-muted-foreground">{shippingNote ?? t("shippingAtCheckout")}</span>;
                } else if (row.key === "shipping" && row.amount === 0) {
                    value = <span className="text-body-sm font-bold text-success-ink">{t("free")}</span>;
                }
                return (
                    <div key={row.key} className="flex items-baseline justify-between gap-4">
                        <dt className={row.key === "discount" ? "text-success-ink" : "text-muted-foreground"}>{label}</dt>
                        <dd>{value}</dd>
                    </div>
                );
            })}
        </dl>
    );
}
