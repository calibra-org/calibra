"use client";

import type { AdminSchemas } from "@calibra/sdk";
import type { Locale } from "@calibra/shared/i18n";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";

import { apiGet } from "./api-client";

export type AdminMessageDelivery = AdminSchemas["schemas"]["AdminMessageDelivery"];
type PaginationMeta = AdminSchemas["schemas"]["PaginationMeta"];

interface MessagesEnvelope {
    data: AdminMessageDelivery[];
    meta: PaginationMeta;
}

/**
 * The shop's outbound message log (`GET /admin/messages`). Never cached server-side; polls every
 * 15s while open so delivery reports flip rows from "sent" to "delivered" without a reload.
 */
export function useMessagesList(query: TableViewQuery) {
    const locale = useLocale() as Locale;
    const sdkQuery = tableViewQueryToSdkQuery(query, {});
    return useQuery<MessagesEnvelope>({
        queryKey: ["admin", "messages", "list", { locale, sdkQuery }],
        queryFn: () => apiGet<MessagesEnvelope>("messages", { locale, query: sdkQuery }),
        placeholderData: keepPreviousData,
        refetchInterval: 15_000,
    });
}
