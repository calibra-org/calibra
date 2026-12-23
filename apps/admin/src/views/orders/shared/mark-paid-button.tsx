"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { toast } from "#/components/ui/toast";
import { HandCoins } from "#/icons";
import { formatMoney, formatOrderNumber } from "#/lib/format";
import { isAwaitingOfflinePayment } from "#/lib/payment-status";
import { useMarkPaid } from "#/lib/queries/orders";
import type { AdminOrder } from "#/lib/types";

interface MarkPaidButtonProps {
    order: AdminOrder;
    size?: "xs" | "sm";
    className?: string;
}

/**
 * «تأیید دریافت وجه» for a cash-on-delivery / bank-transfer order the shop is still waiting on.
 * Renders nothing for any other payment state. The confirm step names the amount and says what
 * happens next, because the action moves the order to processing and notifies the customer.
 */
export function MarkPaidButton({ order, size = "sm", className }: MarkPaidButtonProps) {
    const t = useTranslations("Orders.markPaid");
    const samples = useTranslations("Samples");
    const locale = useLocale() as Locale;
    const markPaid = useMarkPaid();
    const [open, setOpen] = useState(false);

    if (!isAwaitingOfflinePayment(order.paymentStatus)) return null;

    const onConfirm = async () => {
        try {
            await markPaid.mutateAsync({ id: order.id });
            toast.add({ title: t("success"), timeout: 2500, data: { tone: "success" } });
            setOpen(false);
        } catch {
            toast.add({ title: t("failed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    const amount = formatMoney(order.grandTotal, locale);
    return (
        <>
            <Button
                size={size}
                variant="outline"
                className={className}
                onClick={() => setOpen(true)}
                disabledReason={order.isSample === true ? samples("orderReason") : undefined}
                data-testid="mark-paid"
            >
                <HandCoins aria-hidden="true" />
                {t("action")}
            </Button>
            <AlertDialog open={open} onOpenChange={setOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t("title", { number: formatOrderNumber(order.orderNumber, locale) })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {order.paymentStatus === "awaiting_collection"
                                ? t("descriptionCod", { amount })
                                : t("descriptionTransfer", { amount })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <Button variant="ghost" onClick={() => setOpen(false)}>
                            {t("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            onClick={onConfirm}
                            disabled={markPaid.isPending}
                            data-testid="mark-paid-confirm"
                        >
                            {t("confirm")}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
