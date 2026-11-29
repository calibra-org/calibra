"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";

export type AdminInventoryItem = AdminSchemas["schemas"]["AdminInventoryItem"];
export type AdminProductAlert = AdminSchemas["schemas"]["AdminProductAlert"];
export type AdminProductAlertSummary = AdminSchemas["schemas"]["AdminProductAlertSummary"];

export interface InventoryEdit {
    variation_id: number | null;
    stock_quantity?: number;
    stock_status?: "instock" | "outofstock" | "onbackorder";
    manage_stock?: boolean;
}

const inventoryKey = (productId: number, locale: string) => ["admin", "products", productId, "inventory", { locale }] as const;
const alertsKey = (productId: number, locale: string) => ["admin", "products", productId, "alerts", { locale }] as const;

/** A product's inventory rows (product-level + per variation). Live — never cached across mounts. */
export function useProductInventory(productId: number) {
    const locale = useLocale();
    return useQuery({
        queryKey: inventoryKey(productId, locale),
        queryFn: ({ signal }) => apiGet<{ data: AdminInventoryItem[] }>(`products/${productId}/inventory`, { locale, signal }),
        select: (res) => res.data,
        staleTime: 0,
    });
}

/** Shopper alerts waiting on a product: the latest rows plus per-type waiting counts. */
export function useProductAlerts(productId: number) {
    const locale = useLocale();
    return useQuery({
        queryKey: alertsKey(productId, locale),
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminProductAlert[]; summary: AdminProductAlertSummary }>(`products/${productId}/alerts`, {
                locale,
                signal,
                query: { limit: 5 },
            }),
        staleTime: 0,
    });
}

/**
 * Saves stock edits (an explicit "Save" — a discrete commit, not settle-then-persist). A variant
 * coming back from sold out notifies its waiting shoppers server-side, so the alert counts are
 * refetched afterwards.
 */
export function useUpdateProductInventory(productId: number) {
    const locale = useLocale();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (items: InventoryEdit[]) =>
            apiMutate<{ data: AdminInventoryItem[] }>("PATCH", `products/${productId}/inventory`, { locale, body: { items } }),
        onSuccess: (res) => {
            qc.setQueryData(inventoryKey(productId, locale), res);
            void qc.invalidateQueries({ queryKey: alertsKey(productId, locale) });
            void qc.invalidateQueries({ queryKey: ["admin", "products", "list"] });
        },
    });
}
