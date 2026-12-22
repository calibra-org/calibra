"use client";

import { absoluteHref } from "@raayti/shared/routes";
import { useTranslations } from "next-intl";

import { DataTableRowActions } from "#/components/ui/data-grid";
import { DropdownMenuItem, DropdownMenuSeparator } from "#/components/ui/dropdown-menu";
import { toast } from "#/components/ui/toast";
import { Copy, ExternalLink, Eye, FilePen, Hash, Pencil, RotateCcw, Trash2 } from "#/icons";
import { useDuplicateProduct, useRestoreProducts } from "#/lib/products/mutations";
import { routes } from "#/lib/routes";
import { shopRoutes } from "#/lib/shop-routes";
import { storefrontHomeUrl } from "#/lib/shop/shop-info";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import type { AdminProduct } from "#/lib/types";

import type { RemoveProductMode } from "./remove-product-dialog";

interface RowActionsProps {
    product: AdminProduct;
    onQuickEdit: () => void;
    onOpenDetail: () => void;
    /** Asks the list to open its removal confirmation (trash, or permanent delete in the trash tab). */
    onRequestRemove: (mode: RemoveProductMode) => void;
}

/**
 * Per-row ⋯ menu. Adapts the action set based on whether the row is in trash:
 *   - Active rows: Edit / Quick edit / Duplicate / View / View on store / Copy link / Copy id / Trash
 *   - Trashed rows: Restore / Delete permanently
 *
 * The removal confirmations are not mounted here: the row unmounts as soon as the product leaves
 * the tab, which would cut the dialog's exit animation, so the list owns them
 * (`RemoveProductDialog`) and this menu only requests one.
 */
export function RowActions({ product, onQuickEdit, onOpenDetail, onRequestRemove }: RowActionsProps) {
    const t = useTranslations("Products.list");
    const duplicateMutation = useDuplicateProduct();
    const restoreMutation = useRestoreProducts();
    const shop = useShopInfo();

    const isTrashed = product.deletedAt !== null && product.deletedAt !== undefined;
    /** The shop's live storefront origin (the same source as the product page's «مشاهده در فروشگاه»). */
    const storefrontOrigin = storefrontHomeUrl(shop?.storefrontUrl);
    const storefrontUrl =
        storefrontOrigin === null
            ? ""
            : absoluteHref(storefrontOrigin, shopRoutes.product.generate({ slug: product.slug.fa || product.id }));

    const onCopyId = () => {
        void navigator.clipboard?.writeText(String(product.id));
        toast.add({ title: t("idCopied"), timeout: 2000, data: { tone: "success" } });
    };

    const onCopyLink = () => {
        void navigator.clipboard?.writeText(storefrontUrl || routes.products.detail.generate({ id: product.id }));
        toast.add({ title: t("linkCopied"), timeout: 2000, data: { tone: "success" } });
    };

    const onDuplicate = async () => {
        try {
            await duplicateMutation.mutateAsync({ id: product.id });
            toast.add({ title: t("duplicated"), timeout: 2500, data: { tone: "success" } });
        } catch {
            toast.add({ title: t("duplicateFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    const onRestore = async () => {
        try {
            await restoreMutation.mutateAsync({ ids: [product.id] });
            toast.add({ title: t("restore.ok"), timeout: 2500, data: { tone: "success" } });
        } catch {
            toast.add({ title: t("restore.failed"), timeout: 4000, data: { tone: "error" } });
        }
    };

    return (
        <DataTableRowActions label={t("rowActionsLabel")}>
            {!isTrashed && (
                <>
                    <DropdownMenuItem onClick={onOpenDetail}>
                        <Pencil className="size-3.5" aria-hidden="true" />
                        {t("actions.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onQuickEdit}>
                        <FilePen className="size-3.5" aria-hidden="true" />
                        {t("actions.quickEdit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onDuplicate}>
                        <Copy className="size-3.5" aria-hidden="true" />
                        {t("actions.duplicate")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabledReason={storefrontUrl === "" ? t("rowActions.noStoreUrl") : undefined}
                        onClick={() => window.open(storefrontUrl, "_blank")}
                    >
                        <Eye className="size-3.5" aria-hidden="true" />
                        {t("actions.view")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        disabledReason={storefrontUrl === "" ? t("rowActions.noStoreUrl") : undefined}
                        onClick={() => window.open(storefrontUrl, "_blank")}
                    >
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                        {t("rowActions.viewOnStore")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={onCopyLink}>
                        <Copy className="size-3.5" aria-hidden="true" />
                        {t("rowActions.copyLink")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onCopyId}>
                        <Hash className="size-3.5" aria-hidden="true" />
                        {t("actions.copyId")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                        onClick={() => onRequestRemove("trash")}
                        className="text-danger hover:bg-danger-subtle hover:text-danger"
                    >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        {t("actions.trash")}
                    </DropdownMenuItem>
                </>
            )}
            {isTrashed && (
                <>
                    <DropdownMenuItem onClick={onRestore}>
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        {t("rowActions.restore")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                        onClick={() => onRequestRemove("force")}
                        className="text-danger hover:bg-danger-subtle hover:text-danger"
                    >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        {t("rowActions.deletePermanently")}
                    </DropdownMenuItem>
                </>
            )}
        </DataTableRowActions>
    );
}
