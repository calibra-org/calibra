"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";

import { toast } from "#/components/ui/toast";
import { apiMutate, proxyErrorMessage } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";
import type { AdminOrder } from "#/lib/types";

import {
    emptyItemsDraft,
    type ItemsDraft,
    type ItemsOperation,
    itemsDraftChanges,
    itemsEstimate,
    itemsOperations,
} from "./items-draft";

/** One {@link ItemsOperation} as its endpoint call. */
function runOperation(orderId: number, op: ItemsOperation, locale: Locale, shop: string): Promise<unknown> {
    const base = `orders/${orderId}`;
    switch (op.kind) {
        case "removeCoupon":
            return apiMutate("DELETE", `${base}/coupons/${encodeURIComponent(op.code)}`, { shop, locale });
        case "removeLine":
            return apiMutate("DELETE", `${base}/line-items/${op.lineId}`, { shop, locale });
        case "updateLine":
            return apiMutate("PATCH", `${base}/line-items/${op.lineId}`, {
                shop,
                locale,
                body: op.price === null ? { quantity: op.quantity } : { quantity: op.quantity, price_override_minor: op.price },
            });
        case "addLine":
            return apiMutate("POST", `${base}/line-items`, {
                shop,
                locale,
                body: {
                    product_id: op.productId,
                    variation_id: op.variationId,
                    quantity: op.quantity,
                    price_override_minor: op.price,
                },
            });
        case "removeFee":
            return apiMutate("DELETE", `${base}/fee-lines/${op.feeId}`, { shop, locale });
        case "addFee":
            return apiMutate("POST", `${base}/fee-lines`, { shop, locale, body: { title: op.title, amount_minor: op.amount } });
        case "removeShipping":
            return apiMutate("DELETE", `${base}/shipping-lines/${op.lineId}`, { shop, locale });
        case "updateShipping":
            return apiMutate("PATCH", `${base}/shipping-lines/${op.lineId}`, {
                shop,
                locale,
                body: { method_code: op.methodCode, title: op.title, total_minor: op.total },
            });
        case "addShipping":
            return apiMutate("POST", `${base}/shipping-lines`, {
                shop,
                locale,
                body: { method_code: op.methodCode, title: op.title, total_minor: op.total },
            });
        case "applyCoupon":
            return apiMutate("POST", `${base}/coupons`, { shop, locale, body: { code: op.code } });
    }
}

export interface ItemsEditor {
    editing: boolean;
    draft: ItemsDraft;
    changes: number;
    isSaving: boolean;
    estimate: ReturnType<typeof itemsEstimate>;
    start: () => void;
    cancel: () => void;
    update: (patch: (draft: ItemsDraft) => ItemsDraft) => void;
    /** Runs the draft's writes in order; stops at the first failure and reports which part failed. */
    save: () => Promise<boolean>;
}

/**
 * The items edit mode (`docs/detail-pages.md` §3.3 (3)): a local draft, the estimated new total, and
 * the save sequence behind the header's «ذخیرهٔ اقلام». The writes run one by one (each endpoint
 * recomputes the totals); one failure stops the rest and names the part, the parts already saved stay
 * saved, and the order reloads, so what is on screen is always what the server holds.
 */
export function useItemsEditor(order: AdminOrder): ItemsEditor {
    const t = useTranslations("Orders.record.itemsEdit");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState<ItemsDraft>(emptyItemsDraft);
    const [isSaving, setIsSaving] = useState(false);

    const changes = itemsDraftChanges(order, draft);
    const estimate = useMemo(() => itemsEstimate(order, draft), [order, draft]);

    const start = useCallback(() => {
        setDraft(emptyItemsDraft());
        setEditing(true);
    }, []);
    const cancel = useCallback(() => {
        setDraft(emptyItemsDraft());
        setEditing(false);
    }, []);
    const update = useCallback((patch: (current: ItemsDraft) => ItemsDraft) => setDraft(patch), []);

    const save = useCallback(async () => {
        const ops = itemsOperations(order, draft);
        if (ops.length === 0) {
            setEditing(false);
            return true;
        }
        setIsSaving(true);
        let failed: { op: ItemsOperation; error: unknown } | null = null;
        for (const op of ops) {
            try {
                await runOperation(order.id, op, locale, shop);
            } catch (error) {
                failed = { op, error };
                break;
            }
        }
        await queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", order.id] });
        void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
        setIsSaving(false);
        if (failed === null) {
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            setDraft(emptyItemsDraft());
            setEditing(false);
            return true;
        }
        toast.add({
            title: t("saveFailed", { part: t(`parts.${failed.op.kind}`) }),
            description: proxyErrorMessage(failed.error),
            timeout: 6000,
            data: { tone: "error" },
        });
        /** The saved parts are now the order's; the edit mode stays open on a fresh draft to try the rest again. */
        setDraft(emptyItemsDraft());
        return false;
    }, [order, draft, locale, shop, queryClient, t]);

    return { editing, draft, changes, isSaving, estimate, start, cancel, update, save };
}
