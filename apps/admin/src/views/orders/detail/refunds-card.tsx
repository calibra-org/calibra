"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Label } from "#/components/ui/label";
import { MoneyInput } from "#/components/ui/money-input";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { formatDateTime, formatMoney } from "#/lib/format";
import { useCreateRefund, useOrderRefunds } from "#/lib/queries/orders";
import type { AdminOrder } from "#/lib/types";

interface RefundsCardProps {
    order: AdminOrder;
    locale: Locale;
}

/**
 * Full + partial refund form, plus a list of every prior refund on the order. Renders as a
 * section body. The composer is intentionally minimalist — a per-line picker is a follow-up
 * once the line-level UI on the items card lands.
 */
export function RefundsCard({ order, locale }: RefundsCardProps) {
    const t = useTranslations("Orders.detail");
    const { data } = useOrderRefunds(order.id);
    const refunds = data?.data ?? [];
    const mutation = useCreateRefund();

    const [amount, setAmount] = useState<number | null>(null);
    const [reason, setReason] = useState("");
    const [restock, setRestock] = useState(false);
    const [open, setOpen] = useState(false);

    const submit = async () => {
        const minor = amount;
        if (minor !== null && minor <= 0) {
            toast.add({ title: t("refundFailed"), timeout: 3500, data: { tone: "error" } });
            return;
        }
        try {
            await mutation.mutateAsync({
                order_id: order.id,
                amount_minor: minor,
                reason: reason.trim() || null,
                restock_requested: restock,
            });
            toast.add({ title: t("refundCreated"), timeout: 2500, data: { tone: "success" } });
            setAmount(null);
            setReason("");
            setRestock(false);
            setOpen(false);
        } catch {
            toast.add({ title: t("refundFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };

    return (
        <div className="@container flex flex-col gap-3">
            {(refunds.length > 0 || open) && (
                <div className="flex justify-end">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setOpen((value) => !value)}
                        data-detail-action="open-refund"
                    >
                        {t("addRefund")}
                    </Button>
                </div>
            )}
            {open && (
                <div className="grid grid-cols-1 gap-3 rounded-md border border-border bg-inset p-3 @md:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="refund-amount">{t("refundAmount")}</Label>
                        <MoneyInput
                            id="refund-amount"
                            valueMinor={amount}
                            onChangeMinor={setAmount}
                            nullable
                            placeholder={formatMoney(order.grandTotal, locale)}
                        />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="refund-reason">{t("refundReason")}</Label>
                        <Textarea
                            id="refund-reason"
                            rows={1}
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                        />
                    </div>
                    <div className="flex items-center gap-2 text-ui">
                        <Switch
                            checked={restock}
                            onCheckedChange={(value) => setRestock(value === true)}
                            aria-label={t("refundRestock")}
                        />
                        <span>{t("refundRestock")}</span>
                    </div>
                    <Button onClick={submit} disabled={mutation.isPending} className="@md:col-start-2">
                        {t("refundSubmit")}
                    </Button>
                </div>
            )}

            {refunds.length === 0 ? (
                !open && (
                    <EmptyState
                        illustration="receipt"
                        title={t("refundsEmpty")}
                        action={
                            <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-detail-action="open-refund">
                                {t("addRefund")}
                            </Button>
                        }
                    />
                )
            ) : (
                <ul className="flex flex-col gap-2">
                    {refunds.map((refund) => (
                        <li
                            key={refund.id}
                            className="flex items-center justify-between rounded-md border border-border bg-card px-3 py-2 text-ui"
                        >
                            <span>
                                #{refund.refund_number} · {formatMoney(refund.amount_minor, locale)}
                            </span>
                            <span className="text-muted-foreground text-meta">
                                {refund.processed_at !== null ? formatDateTime(refund.processed_at, locale) : "—"}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
