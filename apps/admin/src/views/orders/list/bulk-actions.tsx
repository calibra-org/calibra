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
import { DataTableBulkBar } from "#/components/ui/data-grid";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { toast } from "#/components/ui/toast";
import { FileText, Mail, Trash2, Wand2 } from "#/icons";
import { runBatched } from "#/lib/bulk/run-batched";
import { formatNumber } from "#/lib/format";
import { useBulkUpdateOrders, useResendConfirmation } from "#/lib/queries/orders";
import type { OrderStatus } from "#/lib/types";
import { ORDER_PDF_MAX_ORDERS } from "#/views/orders/pdf/handle";
import { orderPdfSheet } from "#/views/orders/pdf/sheet-definition";

const BULK_STATUS_TARGETS: OrderStatus[] = ["processing", "completed", "on_hold", "cancelled"];

interface BulkActionsProps {
    selectedIds: ReadonlySet<string>;
    onClear: () => void;
    /** A sample order is among the selected rows: it refuses every change, so the changing actions say so. */
    withSamples?: boolean;
}

/**
 * Floating bulk-action pill rendered when ≥1 row is selected. Status changes batch through one
 * `POST /orders/{id}/status` per row inside the mutation (the state machine validates each), the
 * trash action goes through `POST /orders/batch` in one shot. The PDF action
 * opens one file of every selected order in the `orders.pdf` sheet.
 * Resend has no batch endpoint, so it loops the per-row `resend-confirmation` call with bounded
 * concurrency behind a live progress toast that ends in a queued / failed summary.
 */
export function BulkActions({ selectedIds, onClear, withSamples = false }: BulkActionsProps) {
    const t = useTranslations("Orders.list");
    const pdfT = useTranslations("Orders.pdf");
    const samples = useTranslations("Samples");
    const blocked = withSamples ? samples("bulkReason") : undefined;
    const locale = useLocale() as Locale;
    const openPdf = orderPdfSheet.useOpen();
    const statusT = useTranslations("OrderStatus");
    const ids = Array.from(selectedIds, (raw) => Number(raw)).filter((n) => Number.isFinite(n));
    const [confirmTrash, setConfirmTrash] = useState(false);

    const bulkMutation = useBulkUpdateOrders();
    const resendMutation = useResendConfirmation();
    const [resending, setResending] = useState(false);

    const resendAll = async () => {
        if (resending || ids.length === 0) return;
        setResending(true);
        const toastId = toast.add({
            title: t("bulkResend.progress", { done: 0, total: ids.length }),
            timeout: 0,
            data: { tone: "loading" },
        });
        const result = await runBatched(ids, (id) => resendMutation.mutateAsync({ id }), {
            onProgress: (done, total) => toast.update(toastId, { title: t("bulkResend.progress", { done, total }) }),
        });
        setResending(false);
        const failed = result.failed.length;
        const sent = result.succeeded.length;
        toast.update(toastId, {
            title: failed === 0 ? t("bulkResend.done", { count: sent }) : t("bulkResend.partial", { sent, failed }),
            description:
                failed === 0 ? undefined : t("bulkResend.failedIds", { ids: result.failed.map((f) => `#${f.item}`).join(", ") }),
            timeout: failed === 0 ? 4000 : 8000,
            data: { tone: failed === 0 ? "success" : "warning" },
        });
        if (failed === 0) onClear();
    };

    const changeStatus = async (status: OrderStatus) => {
        try {
            await bulkMutation.mutateAsync({
                statusChanges: ids.map((id) => ({ id, to_status: status, reason: "bulk action" })),
            });
            toast.add({ title: t("bulkStatusChanged"), timeout: 2500, data: { tone: "success" } });
            onClear();
        } catch {
            toast.add({ title: t("bulkFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    const trashAll = async () => {
        try {
            await bulkMutation.mutateAsync({ deleteIds: ids });
            toast.add({ title: t("bulkTrashed"), timeout: 2500, data: { tone: "success" } });
            onClear();
            setConfirmTrash(false);
        } catch {
            toast.add({ title: t("bulkFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    const exportPdf = () => {
        if (ids.length > ORDER_PDF_MAX_ORDERS) {
            toast.add({
                title: pdfT("tooMany", { label: formatNumber(ORDER_PDF_MAX_ORDERS, locale) }),
                description: pdfT("tooManyHint"),
                timeout: 5000,
                data: { tone: "warning" },
            });
            return;
        }
        openPdf({ ids, document: "invoice" });
    };

    return (
        <>
            <DataTableBulkBar
                selectedCount={selectedIds.size}
                onClear={onClear}
                clearLabel={t("clearSelection")}
                label={(count) => t("selectedCount", { count })}
            >
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={(props) => (
                            <Button
                                {...props}
                                variant="ghost"
                                size="sm"
                                disabledReason={blocked}
                                className="h-7 gap-1.5 px-2 text-background hover:bg-background/10 hover:text-background"
                            >
                                <Wand2 className="size-3.5" aria-hidden="true" />
                                {t("bulk.status")}
                            </Button>
                        )}
                    />
                    <DropdownMenuContent align="center">
                        {BULK_STATUS_TARGETS.map((status) => (
                            <DropdownMenuItem key={status} onClick={() => changeStatus(status)}>
                                {statusT(status)}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 px-2 text-background hover:bg-background/10 hover:text-background"
                    onClick={exportPdf}
                >
                    <FileText className="size-3.5" aria-hidden="true" />
                    {t("bulk.print")}
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 px-2 text-background hover:bg-background/10 hover:text-background"
                    onClick={resendAll}
                    disabled={resending}
                    disabledReason={blocked}
                >
                    <Mail className="size-3.5" aria-hidden="true" />
                    {t("bulk.resendConfirmation")}
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 px-2 text-inverse-danger hover:bg-danger-solid hover:text-danger-foreground"
                    onClick={() => setConfirmTrash(true)}
                    disabledReason={blocked}
                >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    {t("bulk.trash")}
                </Button>
            </DataTableBulkBar>

            <AlertDialog open={confirmTrash} onOpenChange={setConfirmTrash}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("bulkTrashTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("bulkTrashDescription", { count: String(ids.length) })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <Button variant="ghost" onClick={() => setConfirmTrash(false)}>
                            {t("cancel")}
                        </Button>
                        <Button variant="destructive" onClick={trashAll} disabled={bulkMutation.isPending}>
                            {t("bulk.trash")}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
