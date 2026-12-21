"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { staffGet } from "./api-client";

export type StaffShopSummary = AdminSchemas["schemas"]["StaffShopSummary"];
export type StaffShopMetrics = AdminSchemas["schemas"]["StaffShopMetrics"];

interface SummaryEnvelope {
    data: StaffShopSummary[];
    meta: { generated_at: string; timezone: string; days: number };
}

/**
 * `GET /staff/shops/summary`: per shop of the account, its address, status, plan, branding and
 * headline numbers (`null` where the member's role can't read them). The API caches it a minute per
 * account, so the list refetches no more often than that.
 */
export function useShopsSummary() {
    const locale = useLocale() as Locale;
    return useQuery<SummaryEnvelope>({
        queryKey: ["staff", "shops-summary", { locale }],
        queryFn: () => staffGet<SummaryEnvelope>("shops/summary", { locale }),
        staleTime: 60_000,
        retry: 1,
    });
}
