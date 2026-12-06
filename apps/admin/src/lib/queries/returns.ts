"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";

type Schemas = AdminSchemas["schemas"];
export type AdminReturnRequest = Schemas["AdminReturnRequest"];
export type AdminReturnCounts = Schemas["AdminReturnCounts"];
export type ReturnTab = keyof AdminReturnCounts;

export const RETURN_TABS: ReturnTab[] = ["all", "requested", "approved", "received", "refunded", "rejected", "cancelled"];

interface ReturnListEnvelope {
    data: AdminReturnRequest[];
    meta: { page: number; limit: number; total: number; lastPage: number };
}

export interface ReturnsListParams {
    tab: ReturnTab;
    page: number;
    limit: number;
    q?: string;
}

/** The return queue for one status tab. Keep-previous via {@link useListQuery}, so a tab switch never flashes empty. */
export function useReturnsList(params: ReturnsListParams) {
    const locale = useLocale() as Locale;
    return useListQuery<ReturnListEnvelope>({
        queryKey: ["admin", "returns", "list", params, { locale }],
        queryFn: () =>
            apiGet<ReturnListEnvelope>("returns", {
                locale,
                query: {
                    tab: params.tab,
                    page: params.page,
                    limit: params.limit,
                    q: params.q && params.q.length > 0 ? params.q : undefined,
                },
            }),
    });
}

/** The `GET returns/counts` key and fetcher, shared by the returns tab strip and the sidebar's count chip. */
export const returnCountsQuery = {
    queryKey: ["admin", "returns", "counts"] as const,
    queryFn: () => apiGet<{ data: AdminReturnCounts }>("returns/counts", { locale: "fa" }),
};

export function useReturnCounts() {
    return useQuery<{ data: AdminReturnCounts }, Error, AdminReturnCounts>({
        ...returnCountsQuery,
        select: (payload) => payload.data,
        staleTime: 10_000,
    });
}

export function useReturn(id: number) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: AdminReturnRequest }, Error, AdminReturnRequest>({
        queryKey: ["admin", "returns", "detail", id, { locale }],
        queryFn: () => apiGet<{ data: AdminReturnRequest }>(`returns/${id}`, { locale }),
        select: (payload) => payload.data,
        enabled: id > 0,
    });
}

export type ReturnAction = "approve" | "reject" | "receive" | "refund";

export interface ReturnActionInput {
    id: number;
    action: ReturnAction;
    note?: string | null;
    restock?: boolean;
}

/**
 * Approve / reject / mark received / refund — discrete operator decisions, each written at once
 * (no settle-then-persist). Refreshes the record, the queue, the counts and the linked order.
 */
export function useReturnAction() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: AdminReturnRequest }, Error, ReturnActionInput>({
        mutationFn: ({ id, action, note, restock }) =>
            apiMutate<{ data: AdminReturnRequest }>("POST", `returns/${id}/${action}`, {
                shop,
                locale,
                body: action === "refund" ? { restock: restock ?? true } : { note: note ?? null },
            }),
        onSuccess: (payload) => {
            queryClient.setQueryData(["admin", "returns", "detail", payload.data.id, { locale }], payload);
        },
        onSettled: (data) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "returns"] });
            if (data) queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", data.data.order_id] });
        },
    });
}
