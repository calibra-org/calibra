"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useCan, useShopSlug } from "#/lib/shop/shop-context";

/** What is left of the sample products, orders and customers a new shop opened with (`docs/samples.md`). */
export type Samples = AdminSchemas["schemas"]["AdminSamples"];
export type SamplesRemoval = AdminSchemas["schemas"]["AdminSamplesRemoval"];

const PENDING_POLL_MS = 4000;

const SAMPLES_KEY = ["admin", "samples"] as const;

/**
 * `GET /admin/samples`, for a member who may remove them (`settings.manage`); others get no request.
 * Never served stale: editing a sample makes it the shop's own, and the removal dialog states these
 * counts. While the samples are still arriving it asks again every few seconds.
 */
export function useSamples() {
    const locale = useLocale();
    const allowed = useCan("settings.manage");
    return useQuery({
        queryKey: SAMPLES_KEY,
        queryFn: ({ signal }) => apiGet<{ data: Samples }>("samples", { locale, signal }),
        select: (payload) => payload.data,
        enabled: allowed,
        staleTime: 0,
        refetchInterval: (query) => (query.state.data?.data.state === "pending" ? PENDING_POLL_MS : false),
    });
}

/** How long the dialog waits for the samples to arrive; they usually take under a second. */
const ARRIVAL_WAIT_MS = 15_000;
const ARRIVAL_POLL_MS = 700;

/** `POST /admin/samples`, then waits until they are there. Resolves with the state it ended in. */
export function useAddSamples() {
    const locale = useLocale();
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<Samples["state"], Error, NonNullable<Samples["kind"]>>({
        mutationFn: async (kind) => {
            const until = Date.now() + ARRIVAL_WAIT_MS;
            let { data } = await apiMutate<{ data: Samples }>("POST", "samples", { shop, locale, body: { kind } });
            while (data.state === "pending" && Date.now() < until) {
                await new Promise((resolve) => setTimeout(resolve, ARRIVAL_POLL_MS));
                ({ data } = await apiGet<{ data: Samples }>("samples", { locale }));
            }
            queryClient.setQueryData<{ data: Samples }>(SAMPLES_KEY, { data });
            return data.state;
        },
        onSuccess: () => void queryClient.invalidateQueries(),
    });
}

/** `DELETE /admin/samples`. Products, orders, customers, reports and the guide all change, so every query refetches. */
export function useRemoveSamples() {
    const locale = useLocale();
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: SamplesRemoval }, Error, void>({
        mutationFn: () => apiMutate("DELETE", "samples", { shop, locale }),
        onSuccess: (payload) => {
            queryClient.setQueryData<{ data: Samples }>(SAMPLES_KEY, { data: payload.data });
            void queryClient.invalidateQueries();
        },
    });
}
