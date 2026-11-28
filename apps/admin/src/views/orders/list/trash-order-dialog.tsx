"use client";

import { useTranslations } from "next-intl";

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
import { useDeleteOrder } from "#/lib/queries/orders";
import type { AdminOrder } from "#/lib/types";

interface TrashOrderDialogProps {
    open: boolean;
    /** The order being confirmed; stays the last one while the dialog animates out. */
    order: AdminOrder | null;
    onOpenChange: (open: boolean) => void;
}

/**
 * List-level trash confirmation for one order. Lives outside the row so the dialog survives the
 * row unmounting once the trashed order drops out of the list, and its exit animation still plays.
 */
export function TrashOrderDialog({ open, order, onOpenChange }: TrashOrderDialogProps) {
    const t = useTranslations("Orders.list");
    const deleteOrder = useDeleteOrder();

    const onTrash = async () => {
        if (order === null) return;
        try {
            await deleteOrder.mutateAsync({ id: order.id });
            toast.add({ title: t("trashed"), timeout: 2500, data: { tone: "success" } });
            onOpenChange(false);
        } catch {
            toast.add({ title: t("trashFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("trashTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t("trashDescription", { number: String(order?.orderNumber ?? "") })}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button variant="destructive" onClick={onTrash} disabled={deleteOrder.isPending || order === null}>
                        {t("actions.trash")}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
