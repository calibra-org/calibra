"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";

/** The first steps of a new shop (`GET /admin/setup-guide`), each read from what the shop really has. */
export type SetupGuide = AdminSchemas["schemas"]["AdminSetupGuide"];
export type SetupStepKey = SetupGuide["steps"][number]["key"];

interface GuideEnvelope {
    data: SetupGuide;
}

const GUIDE_KEY = ["admin", "setup-guide"] as const;

/** How often the guide asks again while the sample products are still being made. */
const PENDING_POLL_MS = 4000;

interface UseSetupGuideOptions {
    /** The server render's read, so the card is there on the first paint and pushes nothing down. */
    initial?: SetupGuide | null;
    enabled?: boolean;
}

/**
 * The guide. Never kept fresh: the steps are done on other pages (and in the design editor's own tab),
 * so coming back to the dashboard or to the window asks again and the step ticks itself.
 */
export function useSetupGuide({ initial, enabled = true }: UseSetupGuideOptions = {}) {
    const locale = useLocale();
    return useQuery({
        queryKey: GUIDE_KEY,
        queryFn: ({ signal }) => apiGet<GuideEnvelope>("setup-guide", { locale, signal }),
        select: (payload) => payload.data,
        initialData: initial ? { data: initial } : undefined,
        enabled,
        staleTime: 0,
        refetchOnWindowFocus: true,
        refetchInterval: (query) => (query.state.data?.data.samples.state === "pending" ? PENDING_POLL_MS : false),
    });
}

/** Hides the guide for the whole shop, or brings it back; the answer is the guide. */
export function useDismissSetupGuide() {
    const locale = useLocale();
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<GuideEnvelope, Error, boolean>({
        mutationFn: (dismissed) => apiMutate("PATCH", "setup-guide", { shop, locale, body: { dismissed } }),
        onSuccess: (payload) => queryClient.setQueryData<GuideEnvelope>(GUIDE_KEY, payload),
    });
}
