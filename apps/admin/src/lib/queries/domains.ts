"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";

/** The shop's addresses (`/api/v1/admin/domains`) and its plan meters (`/api/v1/admin/usage`). */
export type ShopDomains = AdminSchemas["schemas"]["AdminDomains"];
export type ShopDomain = AdminSchemas["schemas"]["AdminDomain"];
export type PlanUsage = AdminSchemas["schemas"]["AdminUsage"];
export type PlanMeter = AdminSchemas["schemas"]["PlanMeter"];

const DOMAINS_KEY = ["admin", "domains"] as const;

export function useDomains() {
    const locale = useLocale();
    return useQuery({
        queryKey: DOMAINS_KEY,
        queryFn: ({ signal }) => apiGet<{ data: ShopDomains }>("domains", { locale, signal }),
        select: (payload) => payload.data,
        staleTime: 0,
    });
}

/** Every domain write answers with the whole list, so it goes straight into the cache. */
function useDomainMutation<TInput>(send: (input: TInput) => { method: "POST" | "DELETE"; path: string; body?: unknown }) {
    const locale = useLocale();
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: ShopDomains }, Error, TInput>({
        mutationFn: (input) => {
            const { method, path, body } = send(input);
            return apiMutate(method, path, { shop, locale, body });
        },
        onSuccess: (payload) => queryClient.setQueryData(DOMAINS_KEY, payload),
    });
}

export const useAddDomain = () => useDomainMutation<string>((domain) => ({ method: "POST", path: "domains", body: { domain } }));
export const useCheckDomain = () => useDomainMutation<number>((id) => ({ method: "POST", path: `domains/${id}/check` }));
export const useMakeMainDomain = () => useDomainMutation<number>((id) => ({ method: "POST", path: `domains/${id}/main` }));
export const useRemoveDomain = () => useDomainMutation<number>((id) => ({ method: "DELETE", path: `domains/${id}` }));

export function usePlanUsage() {
    const locale = useLocale();
    return useQuery({
        queryKey: ["admin", "usage"],
        queryFn: ({ signal }) => apiGet<{ data: PlanUsage }>("usage", { locale, signal }),
        select: (payload) => payload.data,
        staleTime: 0,
    });
}
