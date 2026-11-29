"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useTranslations } from "next-intl";

import { Separator } from "#/components/ui/separator";
import { formatMoney } from "#/lib/format";
import { amountReceived } from "#/lib/payment-status";
import type { AdminOrder } from "#/lib/types";

interface SummaryCardProps {
    order: AdminOrder;
    locale: Locale;
}

/**
 * Money breakdown — items / shipping / tax / discount / grand total, then what was received,
 * refunded and is still due. "Received" follows the server's `payment_status`, so a
 * cash-on-delivery order shows its full total as due until the shop confirms the collection.
 */
export function SummaryCard({ order, locale }: SummaryCardProps) {
    const t = useTranslations("Orders.detail");
    const tMoney = useTranslations("Orders.list.preview.summary");
    const paid = amountReceived(order);
    const due = Math.max(0, order.grandTotal - paid);
    return (
        <div className="flex flex-col gap-2 text-sm">
            <Row label={t("itemsTotal")} value={formatMoney(order.itemsTotal, locale)} />
            <Row label={t("shippingTotal")} value={formatMoney(order.shippingTotal, locale)} />
            <Row label={t("taxTotal")} value={formatMoney(order.taxTotal, locale)} />
            {order.feesTotal > 0 && <Row label={t("feesTotal")} value={formatMoney(order.feesTotal, locale)} />}
            {order.discountTotal > 0 && (
                <Row label={t("discountTotal")} value={formatMoney(-order.discountTotal, locale)} muted />
            )}
            <Separator />
            <Row label={t("grandTotal")} value={formatMoney(order.grandTotal, locale)} emphasis />
            <Row label={tMoney("paid")} value={formatMoney(paid, locale)} />
            {order.refundedTotal > 0 && <Row label={tMoney("refunded")} value={formatMoney(-order.refundedTotal, locale)} />}
            <Row label={tMoney("due")} value={formatMoney(due, locale)} />
        </div>
    );
}

function Row({ label, value, muted, emphasis }: { label: string; value: string; muted?: boolean; emphasis?: boolean }) {
    return (
        <div className="flex justify-between">
            <span className={emphasis ? "font-semibold text-base" : muted ? "text-success" : "text-muted-foreground"}>
                {label}
            </span>
            <span
                className={
                    emphasis ? "font-semibold text-base tabular-nums" : muted ? "text-success tabular-nums" : "tabular-nums"
                }
            >
                {value}
            </span>
        </div>
    );
}
