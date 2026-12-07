"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import {
    toAdminCustomer,
    toAdminCustomerCounts,
    toAdminCustomerMarketingHistory,
    toAdminCustomerMarketingPrefs,
    toAdminCustomerNote,
    toAdminCustomerSegment,
    toAdminCustomerStats,
    toAdminCustomerStatusHistory,
    toAdminCustomerTag,
    toAdminCustomerTimeline,
} from "#/lib/adapters/customers";
import { runBatched } from "#/lib/bulk/run-batched";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";
import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import type {
    AdminCustomer,
    AdminCustomerCounts,
    AdminCustomerMarketingHistory,
    AdminCustomerMarketingPrefs,
    AdminCustomerNote,
    AdminCustomerSegment,
    AdminCustomerStatsDetail,
    AdminCustomerStatusHistory,
    AdminCustomerTagRow,
    AdminCustomerTimelineEntry,
    Paginated,
} from "#/lib/types";

export type CustomerTabKey = "any" | "account" | "guest" | "big" | "new" | "inactive" | "no_address" | "trashed";

/**
 * Inputs accepted by {@link useCustomersList}. `query` carries the unified TableView grammar
 * (filter / filterOr / sort / page / limit). Every other field is a top-level extra whose key is
 * the EXACT wire key the controller's `compileStrict` declares
 * (`apps/api/app/validators/admin/customer_validator.ts`) — so the params object, the URL, and the
 * request all read identically. These cover what TableView can't model: tab-strip scopes,
 * free-text search across many columns, join-traversing facets (tags/cities), aggregate-based
 * filters (with_orders, last_order_*), and the `include_stats` response-shape flag.
 */
export interface CustomersListParams {
    query?: TableViewQuery;
    q?: string;
    tab?: CustomerTabKey;
    include_stats?: boolean;
    cities?: string[];
    tags?: string[];
    opt_in_email?: boolean;
    opt_in_sms?: boolean;
    /** Inclusive ISO date-time bounds for the customer's most-recent counted order. The
     * picker primitive computes these via {@link dateFilterValueToTableViewFilter}. */
    last_order_after?: string;
    last_order_before?: string;
    has_national_id?: boolean;
    with_orders?: boolean;
    no_orders?: boolean;
}

interface ListEnvelope {
    data: Parameters<typeof toAdminCustomer>[0][];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

/**
 * Top-level extras the customers endpoint accepts. Keys mirror the controller's `compileStrict`
 * extras verbatim; the `satisfies` at the call site flags a typo'd key before it can 422.
 */
interface CustomersListExtras {
    q?: string;
    tab?: CustomerTabKey;
    include_stats?: boolean;
    cities?: string;
    tags?: string;
    opt_in_email?: boolean;
    opt_in_sms?: boolean;
    last_order_after?: string;
    last_order_before?: string;
    has_national_id?: boolean;
    with_orders?: boolean;
    no_orders?: boolean;
}

export function useCustomersList(params: CustomersListParams = {}) {
    const locale = useLocale() as Locale;
    const includeStats = params.include_stats ?? true;
    const query: TableViewQuery = params.query ?? { page: 1, limit: 20, filter: [], filterOr: [], sort: [] };
    const csv = (arr?: string[]) => (arr && arr.length > 0 ? arr.join(",") : undefined);
    const sdkQuery = tableViewQueryToSdkQuery(query, {
        q: params.q,
        tab: params.tab,
        include_stats: includeStats,
        cities: csv(params.cities),
        tags: csv(params.tags),
        opt_in_email: params.opt_in_email,
        opt_in_sms: params.opt_in_sms,
        last_order_after: params.last_order_after,
        last_order_before: params.last_order_before,
        has_national_id: params.has_national_id,
        with_orders: params.with_orders,
        no_orders: params.no_orders,
    } satisfies CustomersListExtras);
    return useListQuery<ListEnvelope, Error, Paginated<AdminCustomer>>({
        queryKey: ["admin", "customers", "list", { locale, sdkQuery }],
        queryFn: () => apiGet<ListEnvelope>("customers", { locale, query: sdkQuery }),
        select: (payload) => ({
            data: (payload.data ?? []).map(toAdminCustomer),
            meta: payload.meta ?? {
                page: query.page,
                limit: query.limit,
                total: payload.data?.length ?? 0,
                lastPage: 1,
            },
        }),
    });
}

export function useCustomer(id: number | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Parameters<typeof toAdminCustomer>[0] }, Error, AdminCustomer | null>({
        queryKey: ["admin", "customers", "detail", { locale, id }],
        queryFn: () => apiGet(`customers/${id}`, { locale }),
        select: (payload) => (payload.data ? toAdminCustomer(payload.data) : null),
        enabled: id !== null && id > 0,
    });
}

export function useCustomerCounts() {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Parameters<typeof toAdminCustomerCounts>[0] }, Error, AdminCustomerCounts>({
        queryKey: ["admin", "customers", "counts", { locale }],
        queryFn: () => apiGet("customers/counts", { locale }),
        select: (payload) => toAdminCustomerCounts(payload.data),
        refetchInterval: 30_000,
    });
}

export function useCustomerStats(id: number | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Parameters<typeof toAdminCustomerStats>[0] }, Error, AdminCustomerStatsDetail>({
        queryKey: ["admin", "customers", "stats", { locale, id }],
        queryFn: () => apiGet(`customers/${id}/stats`, { locale }),
        select: (payload) => toAdminCustomerStats(payload.data),
        enabled: id !== null && id > 0,
        staleTime: 60_000,
    });
}

export function useCustomerNotes(customerId: number | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Parameters<typeof toAdminCustomerNote>[0][] }, Error, AdminCustomerNote[]>({
        queryKey: ["admin", "customers", "notes", { locale, customerId }],
        queryFn: () => apiGet(`customers/${customerId}/notes`, { locale }),
        select: (payload) => payload.data.map(toAdminCustomerNote),
        enabled: customerId !== null && customerId > 0,
    });
}

export function useAddCustomerNote(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: string) =>
            apiMutate<{ data: Parameters<typeof toAdminCustomerNote>[0] }>("POST", `customers/${customerId}/notes`, {
                shop,
                locale,
                body: { body },
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "notes", { locale, customerId }] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "timeline"] });
        },
    });
}

export function useUpdateCustomerNote(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: string }) =>
            apiMutate("PATCH", `customers/${customerId}/notes/${id}`, { shop, locale, body: { body } }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "notes", { locale, customerId }] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "timeline"] });
        },
    });
}

export function useDeleteCustomerNote(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => apiMutate("DELETE", `customers/${customerId}/notes/${id}`, { shop, locale }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "notes", { locale, customerId }] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "timeline"] });
        },
    });
}

export function useCustomerTagSuggestions(q: string) {
    const locale = useLocale() as Locale;
    return useListQuery<{ data: Parameters<typeof toAdminCustomerTag>[0][] }, Error, AdminCustomerTagRow[]>({
        queryKey: ["admin", "customer-tags", { locale, q }],
        /** The API rejects an empty `q` (min length 1), so the unfiltered suggestion list omits it. */
        queryFn: () => apiGet("customer-tags", { locale, query: q.trim() === "" ? { limit: 50 } : { q: q.trim(), limit: 50 } }),
        select: (payload) => payload.data.map(toAdminCustomerTag),
    });
}

export function useAttachCustomerTag(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (tag: string) =>
            apiMutate<{ data: Parameters<typeof toAdminCustomerTag>[0] }>("POST", `customers/${customerId}/tags`, {
                shop,
                locale,
                body: { tag },
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "list"] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "detail", { locale, id: customerId }] });
        },
    });
}

export function useDetachCustomerTag(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (tagId: number) => apiMutate("DELETE", `customers/${customerId}/tags/${tagId}`, { shop, locale }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "list"] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "detail", { locale, id: customerId }] });
        },
    });
}

export function useCustomerSegments() {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Parameters<typeof toAdminCustomerSegment>[0][] }, Error, AdminCustomerSegment[]>({
        queryKey: ["admin", "customer-segments", { locale }],
        queryFn: () => apiGet("customer-segments", { locale }),
        select: (payload) => payload.data.map(toAdminCustomerSegment),
    });
}

export function useCreateCustomerSegment() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: { name: string; filters: Record<string, unknown>; is_pinned?: boolean }) =>
            apiMutate<{ data: Parameters<typeof toAdminCustomerSegment>[0] }>("POST", "customer-segments", {
                shop,
                locale,
                body: input,
            }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "customer-segments", { locale }] }),
    });
}

export function useUpdateCustomerSegment() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, ...input }: { id: number; name: string; filters: Record<string, unknown>; is_pinned?: boolean }) =>
            apiMutate<{ data: Parameters<typeof toAdminCustomerSegment>[0] }>("PATCH", `customer-segments/${id}`, {
                shop,
                locale,
                body: input,
            }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "customer-segments", { locale }] }),
    });
}

export function useDeleteCustomerSegment() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => apiMutate("DELETE", `customer-segments/${id}`, { shop, locale }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "customer-segments", { locale }] }),
    });
}

export function useCustomerMarketingPrefs(customerId: number | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Parameters<typeof toAdminCustomerMarketingPrefs>[0] }, Error, AdminCustomerMarketingPrefs>({
        queryKey: ["admin", "customers", "marketing", { locale, customerId }],
        queryFn: () => apiGet(`customers/${customerId}/marketing`, { locale }),
        select: (payload) => toAdminCustomerMarketingPrefs(payload.data),
        enabled: customerId !== null && customerId > 0,
    });
}

export function useUpdateCustomerMarketingPref(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: { channel: "email" | "sms" | "phone"; opt_in: boolean; source?: string }) =>
            apiMutate<{ data: Parameters<typeof toAdminCustomerMarketingPrefs>[0] }>(
                "PATCH",
                `customers/${customerId}/marketing`,
                { shop, locale, body: input },
            ),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "marketing", { locale, customerId }] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "marketing-history", { locale, customerId }] });
        },
    });
}

export function useCustomerMarketingHistory(customerId: number | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Parameters<typeof toAdminCustomerMarketingHistory>[0][] }, Error, AdminCustomerMarketingHistory[]>({
        queryKey: ["admin", "customers", "marketing-history", { locale, customerId }],
        queryFn: () => apiGet(`customers/${customerId}/marketing/history`, { locale }),
        select: (payload) => payload.data.map(toAdminCustomerMarketingHistory),
        enabled: customerId !== null && customerId > 0,
    });
}

export function useUpdateCustomerStatus(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ status, reason, force }: { status: "active" | "suspended"; reason?: string; force?: boolean }) =>
            apiMutate("PATCH", `customers/${customerId}/status`, {
                shop,
                locale,
                body: { status, reason },
                query: force === true ? { force: "1" } : undefined,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "detail", { locale, id: customerId }] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "list"] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "counts"] });
        },
    });
}

/**
 * Row-level status mutation for the list page where the id is only known per row. Same wire
 * shape as {@link useUpdateCustomerStatus} but the id comes through the mutation arg, so the
 * hook stays unconditional at the top of the component (rules-of-hooks).
 */
export function useBulkRowStatusMutation() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({
            customerId,
            status,
            reason,
            force,
        }: {
            customerId: number;
            status: "active" | "suspended";
            reason?: string;
            force?: boolean;
        }) =>
            apiMutate("PATCH", `customers/${customerId}/status`, {
                shop,
                locale,
                body: { status, reason },
                query: force === true ? { force: "1" } : undefined,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers"] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "counts"] });
        },
    });
}

/** Row-level password reset trigger — mirrors {@link useSendPasswordReset} with id in the mutation arg. */
export function useBulkRowPasswordResetMutation() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation({
        mutationFn: (customerId: number) => apiMutate("POST", `customers/${customerId}/send-password-reset`, { shop, locale }),
    });
}

export function useCustomerStatusHistory(customerId: number | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Parameters<typeof toAdminCustomerStatusHistory>[0][] }, Error, AdminCustomerStatusHistory[]>({
        queryKey: ["admin", "customers", "status-history", { locale, customerId }],
        queryFn: () => apiGet(`customers/${customerId}/status-history`, { locale }),
        select: (payload) => payload.data.map(toAdminCustomerStatusHistory),
        enabled: customerId !== null && customerId > 0,
    });
}

export function useCustomerTimeline(customerId: number | null, types: string[] = []) {
    const locale = useLocale() as Locale;
    const typesParam = types.length > 0 ? types.join(",") : undefined;
    return useListQuery<
        { data: Array<Parameters<typeof toAdminCustomerTimeline>[0][number]> },
        Error,
        AdminCustomerTimelineEntry[]
    >({
        queryKey: ["admin", "customers", "timeline", { locale, customerId, typesParam }],
        scope: customerId,
        queryFn: () => apiGet(`customers/${customerId}/timeline`, { locale, query: { types: typesParam, limit: 100 } }),
        select: (payload) => toAdminCustomerTimeline(payload.data),
        enabled: customerId !== null && customerId > 0,
    });
}

export function useConvertCustomerToAccount(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: { email: string; password?: string; send_password_reset_email?: boolean }) =>
            apiMutate("POST", `customers/${customerId}/convert-to-account`, { shop, locale, body: input }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "detail", { locale, id: customerId }] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "list"] });
        },
    });
}

export function useSendPasswordReset(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation({
        mutationFn: () => apiMutate("POST", `customers/${customerId}/send-password-reset`, { shop, locale }),
    });
}

export function useImpersonateCustomer(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation({
        mutationFn: () =>
            apiMutate<{
                data: {
                    token: string;
                    token_query_param: string;
                    expires_at: string;
                    impersonator_id: string;
                    customer_id: string;
                    event_id: string;
                };
            }>("POST", `customers/${customerId}/impersonate`, { shop, locale }),
    });
}

export function useMergeCustomers() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: {
            primary_id: number;
            duplicate_ids: number[];
            strategy?: { addresses?: string; tags?: string; marketing_prefs?: string };
        }) => apiMutate("POST", "customers/merge", { shop, locale, body: input }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers"] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "counts"] });
        },
    });
}

export interface NewCustomerInput {
    first_name: string;
    last_name: string;
    email?: string;
    password?: string;
    /** With `email` and no `password`: email the customer a link to set one (staff can only do this). */
    send_password_reset_email?: boolean;
    phone?: string | null;
    country_default?: string;
    acquisition_channel?: string;
}

export function useCreateCustomer() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: NewCustomerInput) =>
            apiMutate<{ data: Parameters<typeof toAdminCustomer>[0] }>("POST", "customers", { shop, locale, body: input }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "list"] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "counts"] });
        },
    });
}

export function useUpdateCustomer(customerId: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: Partial<Pick<NewCustomerInput, "first_name" | "last_name" | "phone" | "country_default">>) =>
            apiMutate("PATCH", `customers/${customerId}`, { shop, locale, body: input }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers", "detail", { locale, id: customerId }] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "list"] });
        },
    });
}

export function useDeleteCustomer() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => apiMutate("DELETE", `customers/${id}`, { shop, locale }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers"] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "counts"] });
        },
    });
}

export function useRestoreCustomer() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => apiMutate("POST", `customers/${id}/restore`, { shop, locale }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers"] });
            qc.invalidateQueries({ queryKey: ["admin", "customers", "counts"] });
        },
    });
}

/** Bulk soft-delete through `POST /customers/batch` (`delete: ids`) — all-or-nothing in one transaction. */
export function useBulkDeleteCustomers() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (ids: number[]) => apiMutate("POST", "customers/batch", { shop, locale, body: { delete: ids } }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers"] });
        },
    });
}

/**
 * Bulk status change. The batch endpoint accepts `status_change` but has no id list to apply it
 * to (it is silently ignored), so this fans out over the per-customer status endpoint and resolves
 * with the per-id outcome instead of rejecting. A suspend that hits active orders (409) counts as a
 * failure; the operator can force it from the row menu.
 */
export function useBulkCustomerStatus() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ ids, status }: { ids: number[]; status: "active" | "suspended" }) =>
            runBatched(ids, (id) => apiMutate("PATCH", `customers/${id}/status`, { shop, locale, body: { status } })),
        onSettled: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers"] });
        },
    });
}

/**
 * Bulk tag add / remove, fanned out per customer for the same reason as {@link useBulkCustomerStatus}
 * (`tag_add` / `tag_remove` on the batch endpoint carry no ids). Removal resolves each typed name
 * to its tag id first because the detach endpoint is keyed by id; names that match no stored tag
 * are already absent, so they are skipped rather than failed.
 */
export function useBulkCustomerTags() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: async ({ ids, mode, tags }: { ids: number[]; mode: "add" | "remove"; tags: string[] }) => {
            if (mode === "add") {
                return runBatched(ids, async (id) => {
                    for (const tag of tags) {
                        await apiMutate("POST", `customers/${id}/tags`, { shop, locale, body: { tag } });
                    }
                });
            }
            const tagIds: number[] = [];
            for (const name of tags) {
                const payload = await apiGet<{ data: { id: string; name: string }[] }>("customer-tags", {
                    locale,
                    query: { q: name, limit: 50 },
                });
                const match = payload.data.find((row) => row.name === name);
                if (match !== undefined) tagIds.push(Number(match.id));
            }
            return runBatched(ids, async (id) => {
                for (const tagId of tagIds) {
                    await apiMutate("DELETE", `customers/${id}/tags/${tagId}`, { shop, locale });
                }
            });
        },
        onSettled: () => {
            qc.invalidateQueries({ queryKey: ["admin", "customers"] });
        },
    });
}
