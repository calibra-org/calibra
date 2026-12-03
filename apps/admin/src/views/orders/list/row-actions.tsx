"use client";

import { useTranslations } from "next-intl";

import { DataTableRowActions } from "#/components/ui/data-grid";
import { DropdownMenuItem, DropdownMenuSeparator } from "#/components/ui/dropdown-menu";
import { toast } from "#/components/ui/toast";
import { Copy, Eye, FileText, Hash, Mail, Pencil, Printer, Trash2, Truck } from "#/icons";
import { useMarkShipped, useResendConfirmation } from "#/lib/queries/orders";
import { routes } from "#/lib/routes";
import type { AdminOrder } from "#/lib/types";

interface RowActionsProps {
    order: AdminOrder;
    onOpenPreview: () => void;
    onOpenDetail: () => void;
    /** Asks the list to open its trash confirmation for this order. */
    onRequestTrash: () => void;
}

/**
 * Per-row ⋯ menu. The trash confirmation is not mounted here: the row unmounts the moment the
 * order leaves the list, which would cut the dialog's exit animation, so the list owns it
 * (`TrashOrderDialog`) and this menu only requests it.
 */
export function RowActions({ order, onOpenPreview, onOpenDetail, onRequestTrash }: RowActionsProps) {
    const t = useTranslations("Orders.list");
    const resend = useResendConfirmation();
    const markShipped = useMarkShipped();

    const onCopyNumber = () => {
        void navigator.clipboard?.writeText(`#${order.orderNumber}`);
        toast.add({ title: t("numberCopied"), timeout: 2000, data: { tone: "success" } });
    };

    const onCopyLink = () => {
        void navigator.clipboard?.writeText(routes.orders.detail.generate({ id: order.id }));
        toast.add({ title: t("linkCopied"), timeout: 2000, data: { tone: "success" } });
    };

    const onResend = async () => {
        try {
            await resend.mutateAsync({ id: order.id });
            toast.add({ title: t("confirmationResent"), timeout: 2500, data: { tone: "success" } });
        } catch {
            toast.add({ title: t("confirmationResendFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    const onMarkShipped = async () => {
        try {
            await markShipped.mutateAsync({ id: order.id });
            toast.add({ title: t("markedShipped"), timeout: 2500, data: { tone: "success" } });
        } catch {
            toast.add({ title: t("markShippedFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    return (
        <DataTableRowActions label={t("rowActionsLabel")}>
            <DropdownMenuItem onClick={onOpenDetail}>
                <Pencil className="size-3.5" aria-hidden="true" />
                {t("actions.open")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onOpenPreview}>
                <Eye className="size-3.5" aria-hidden="true" />
                {t("actions.quickPreview")}
            </DropdownMenuItem>
            {order.status === "processing" && (
                <DropdownMenuItem onClick={onMarkShipped} disabled={markShipped.isPending}>
                    <Truck className="size-3.5" aria-hidden="true" />
                    {t("actions.markShipped")}
                </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={onResend} disabled={resend.isPending}>
                <Mail className="size-3.5" aria-hidden="true" />
                {t("actions.resendConfirmation")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
                onClick={() => window.open(routes.orders.invoice.generate({ id: order.id }, { print: 1 }), "_blank")}
            >
                <Printer className="size-3.5" aria-hidden="true" />
                {t("actions.printInvoice")}
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => window.open(routes.orders.packingSlip.generate({ id: order.id }, { print: 1 }), "_blank")}
            >
                <FileText className="size-3.5" aria-hidden="true" />
                {t("actions.printPackingSlip")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onCopyLink}>
                <Copy className="size-3.5" aria-hidden="true" />
                {t("actions.copyLink")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onCopyNumber}>
                <Hash className="size-3.5" aria-hidden="true" />
                {t("actions.copyNumber")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onRequestTrash} className="text-danger hover:bg-danger-subtle hover:text-danger">
                <Trash2 className="size-3.5" aria-hidden="true" />
                {t("actions.trash")}
            </DropdownMenuItem>
        </DataTableRowActions>
    );
}
