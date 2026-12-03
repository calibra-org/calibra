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
import { useForceDeleteProducts, useTrashProducts } from "#/lib/products/mutations";
import type { AdminProduct } from "#/lib/types";

/** Which removal the operator asked to confirm: move to trash, or delete a trashed row for good. */
export type RemoveProductMode = "trash" | "force";

/** One pending removal confirmation, set by the row menu and cleared when the dialog closes. */
export interface RemoveProductTarget {
    product: AdminProduct;
    mode: RemoveProductMode;
}

interface RemoveProductDialogProps {
    open: boolean;
    /** The removal being confirmed; mounted through `OverlayTarget`, so it stays filled while the dialog animates out. */
    target: RemoveProductTarget;
    onOpenChange: (open: boolean) => void;
    /** Called once the removal succeeded, before the dialog closes (the product page re-reads or leaves). */
    onRemoved?: (mode: RemoveProductMode) => void;
}

/**
 * List-level confirmation for trashing or permanently deleting one product. Mounted outside the
 * row so the dialog survives the row unmounting once the product leaves the current tab, and its
 * exit animation still plays.
 */
export function RemoveProductDialog({ open, target, onOpenChange, onRemoved }: RemoveProductDialogProps) {
    const t = useTranslations("Products.list");
    const trashMutation = useTrashProducts();
    const forceMutation = useForceDeleteProducts();
    const isForce = target.mode === "force";
    const name = target.product.name.fa;
    const isPending = isForce ? forceMutation.isPending : trashMutation.isPending;

    const onConfirm = async () => {
        const ids = [target.product.id];
        if (target.mode === "force") {
            try {
                await forceMutation.mutateAsync({ ids });
                toast.add({ title: t("forceDelete.ok"), timeout: 2500, data: { tone: "success" } });
                onRemoved?.("force");
                onOpenChange(false);
            } catch {
                toast.add({ title: t("forceDelete.failed"), timeout: 4000, data: { tone: "error" } });
            }
            return;
        }
        try {
            await trashMutation.mutateAsync({ ids });
            toast.add({ title: t("trashed"), timeout: 2500, data: { tone: "success" } });
            onRemoved?.("trash");
            onOpenChange(false);
        } catch {
            toast.add({ title: t("trashFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{isForce ? t("forceDelete.title") : t("trashTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {isForce ? t("forceDelete.description", { name }) : t("trashDescription", { name })}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button variant="destructive" onClick={onConfirm} disabled={isPending}>
                        {isForce ? t("forceDelete.confirm") : t("actions.trash")}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
