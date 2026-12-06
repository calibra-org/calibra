"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type QueryClient, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { patchListForBulk, tabOfListKey } from "#/lib/pages/bulk";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";
import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import type { Paginated } from "#/lib/types";

/**
 * Admin Pages (spec `apps/web/docs/pages.md` §8): the merchant's content pages. Meta (title, slug,
 * SEO, visibility, trash) is edited here; the body is designed in the Composer. Every call goes
 * through the same-origin proxy (`/api/admin/pages/...`) and is typed by the SDK admin schemas.
 */

type Schemas = AdminSchemas["schemas"];

export type AdminPageSummary = Schemas["AdminPageSummary"];
export type AdminPage = Schemas["AdminPage"];
export type AdminPageCounts = Schemas["AdminPageCounts"];
export type AdminPagePreset = Schemas["AdminPagePreset"];
export type AdminPageCreate = Schemas["AdminPageCreate"];
export type AdminPageUpdate = Schemas["AdminPageUpdate"];
export type AdminPageRecommendedResult = Schemas["AdminPageRecommendedResult"];
export type PageSlugCheck = Schemas["PageSlugCheck"];
export type PageReference = Schemas["PageReference"];
export type PageDisplayStatus = Schemas["PageDisplayStatus"];
export type PagePresetKey = AdminPagePreset["key"];

/** The list's status tabs, in strip order (`all` leaves the trash out). */
export const PAGE_TABS = ["all", "published", "hidden", "draft", "trash"] as const;
export type PageTab = (typeof PAGE_TABS)[number];

/**
 * Top-level extras `GET /admin/pages` accepts besides the TableView grammar. Keys are the wire keys
 * the controller validates (`q`, `status`); anything else would 422.
 */
export interface PagesListParams {
    query?: TableViewQuery;
    q?: string;
    status?: PageTab;
}

const PER_PAGE_DEFAULT = 25;

/** Every pages query key starts here, so one invalidation refreshes the list, counts and details. */
const ROOT = ["admin", "pages"] as const;

interface ListEnvelope {
    data: AdminPageSummary[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

export function usePagesList(params: PagesListParams = {}) {
    const locale = useLocale() as Locale;
    const query: TableViewQuery = params.query ?? { page: 1, limit: PER_PAGE_DEFAULT, filter: [], filterOr: [], sort: [] };
    const sdkQuery = tableViewQueryToSdkQuery(query, {
        q: params.q?.trim() || undefined,
        status: params.status !== undefined && params.status !== "all" ? params.status : undefined,
    } satisfies Omit<PagesListParams, "query">);
    return useListQuery<ListEnvelope, Error, Paginated<AdminPageSummary>>({
        queryKey: [...ROOT, "list", { locale, sdkQuery }],
        queryFn: ({ signal }) => apiGet<ListEnvelope>("pages", { locale, query: sdkQuery, signal }),
        select: (payload) => ({
            data: payload.data ?? [],
            meta: payload.meta ?? { page: query.page, limit: query.limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
    });
}

export function usePageCounts() {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "counts", { locale }],
        queryFn: ({ signal }) => apiGet<{ data: AdminPageCounts }>("pages/counts", { locale, signal }),
        select: (payload) => payload.data,
        staleTime: 30_000,
    });
}

/** The template's starter pages; an empty list means the template cannot design pages. */
export function usePagePresets() {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "presets", { locale }],
        queryFn: ({ signal }) => apiGet<{ data: AdminPagePreset[] }>("pages/presets", { locale, signal }),
        select: (payload) => payload.data,
        staleTime: 60_000,
    });
}

/** Whether `id` can name a page (a positive safe integer); the detail query stays off otherwise. */
export function isPageId(id: number | null | undefined): id is number {
    return typeof id === "number" && Number.isSafeInteger(id) && id > 0;
}

export function usePage(id: number | null) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "detail", { locale, id }],
        queryFn: ({ signal }) => apiGet<{ data: AdminPage }>(`pages/${id}`, { locale, signal }),
        select: (payload) => payload.data,
        enabled: isPageId(id),
    });
}

/**
 * The server's verdict on a slug (normalized, available, why not). `slug` is already normalized
 * and debounced by the caller; `pageId` makes the page's own current and old slugs count as free.
 */
export function useSlugCheck(slug: string, pageId?: number, enabled = true) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "slug-check", { locale, slug, pageId: pageId ?? null }],
        queryFn: ({ signal }) =>
            apiGet<{ data: PageSlugCheck }>("pages/slug-check", { locale, signal, query: { slug, page_id: pageId } }),
        select: (payload) => payload.data,
        enabled: enabled && slug.length > 0,
        staleTime: 5_000,
    });
}

/** Where the page is linked from (the main design and other pages); refetched whenever it is shown. */
export function usePageReferences(id: number | null, enabled = true) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "references", { locale, id }],
        queryFn: ({ signal }) => apiGet<{ data: PageReference[] }>(`pages/${id}/references`, { locale, signal }),
        select: (payload) => payload.data,
        enabled: enabled && isPageId(id),
        staleTime: 0,
    });
}

/**
 * The references of several pages at once (the bulk trash / delete confirms), sharing each page's
 * cache entry with {@link usePageReferences}. `references` maps an id to its list, `undefined`
 * while that one loads.
 */
export function useManyPageReferences(ids: readonly number[], enabled: boolean) {
    const locale = useLocale() as Locale;
    return useQueries({
        queries: ids.map((id) => ({
            queryKey: [...ROOT, "references", { locale, id }],
            queryFn: ({ signal }: { signal: AbortSignal }) =>
                apiGet<{ data: PageReference[] }>(`pages/${id}/references`, { locale, signal }),
            enabled: enabled && isPageId(id),
            staleTime: 0,
        })),
        combine: (results) => ({
            references: new Map(ids.map((id, index) => [id, results[index]?.data?.data] as const)),
            isLoading: results.some((result) => result.isPending && result.fetchStatus !== "idle"),
        }),
    });
}

function invalidatePages(qc: QueryClient) {
    return qc.invalidateQueries({ queryKey: ROOT });
}

/** Writes the fresh detail into its cache entry, so the settings form re-seeds without a refetch flash. */
function primeDetail(qc: QueryClient, locale: string, page: AdminPage) {
    qc.setQueryData([...ROOT, "detail", { locale, id: page.id }], { data: page });
}

export function useCreatePage() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPage, Error, AdminPageCreate>({
        mutationFn: async (body) => (await apiMutate<{ data: AdminPage }>("POST", "pages", { shop, locale, body })).data,
        onSuccess: (page) => {
            primeDetail(qc, locale, page);
            void invalidatePages(qc);
        },
    });
}

export function useUpdatePage(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPage, Error, AdminPageUpdate>({
        mutationFn: async (body) => (await apiMutate<{ data: AdminPage }>("PATCH", `pages/${id}`, { shop, locale, body })).data,
        onSuccess: (page) => {
            primeDetail(qc, locale, page);
            void invalidatePages(qc);
        },
    });
}

/** "Visible on store". Same-value writes are a no-op server-side; the switch settles before it calls. */
export function usePageVisibility(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPage, Error, boolean>({
        mutationFn: async (visible) =>
            (await apiMutate<{ data: AdminPage }>("POST", `pages/${id}/visibility`, { shop, locale, body: { visible } })).data,
        onSuccess: (page) => {
            primeDetail(qc, locale, page);
            void invalidatePages(qc);
        },
    });
}

export function useDuplicatePage() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPage, Error, number>({
        mutationFn: async (id) => (await apiMutate<{ data: AdminPage }>("POST", `pages/${id}/duplicate`, { shop, locale })).data,
        onSuccess: (page) => {
            primeDetail(qc, locale, page);
            void invalidatePages(qc);
        },
    });
}

/** Moves a page to the trash (204). Its slugs stay reserved until it is deleted permanently. */
export function useTrashPage() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<void, Error, number>({
        mutationFn: (id) => apiMutate<void>("DELETE", `pages/${id}`, { shop, locale }),
        onSuccess: () => void invalidatePages(qc),
    });
}

export function useRestorePage() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPage, Error, number>({
        mutationFn: async (id) => (await apiMutate<{ data: AdminPage }>("POST", `pages/${id}/restore`, { shop, locale })).data,
        onSuccess: (page) => {
            primeDetail(qc, locale, page);
            void invalidatePages(qc);
        },
    });
}

/** Deletes a trashed, unreferenced page for good; 409 `E_PAGE_REFERENCED` carries the references. */
export function useDeletePage() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<void, Error, number>({
        mutationFn: (id) => apiMutate<void>("DELETE", `pages/${id}/permanent`, { shop, locale }),
        onSuccess: () => void invalidatePages(qc),
    });
}

export type AdminPageBulk = Schemas["AdminPageBulk"];
export type AdminPageBulkResult = Schemas["AdminPageBulkResult"];
export type AdminPageBulkItem = Schemas["AdminPageBulkItem"];

/**
 * One action on many pages (`POST pages/bulk`). Optimistic: every cached list page is patched at
 * once (rows change in place or leave their tab, `meta.total` follows) and rolled back if the
 * request fails. The answer is per page, so once it lands the lists, counts and details refetch:
 * a page the API skipped snaps back to the server's truth.
 */
export function useBulkPages() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<
        AdminPageBulkResult,
        Error,
        AdminPageBulk,
        { snapshot: Array<[readonly unknown[], ListEnvelope | undefined]> }
    >({
        mutationFn: async (body) =>
            (await apiMutate<{ data: AdminPageBulkResult }>("POST", "pages/bulk", { shop, locale, body })).data,
        onMutate: async ({ action, ids }) => {
            const listKey = [...ROOT, "list"];
            await qc.cancelQueries({ queryKey: listKey });
            const snapshot = qc.getQueriesData<ListEnvelope>({ queryKey: listKey });
            const selected = new Set(ids);
            for (const [key, value] of snapshot) {
                if (value === undefined) continue;
                qc.setQueryData<ListEnvelope>(key, patchListForBulk(value, tabOfListKey(key), action, selected));
            }
            return { snapshot };
        },
        onError: (_error, _body, context) => {
            for (const [key, value] of context?.snapshot ?? []) qc.setQueryData(key, value);
        },
        onSettled: () => invalidatePages(qc),
    });
}

/** Creates the recommended pages the owner ticked (About, Contact, Terms, …) as drafts. */
export function useCreateRecommended() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPageRecommendedResult, Error, readonly string[]>({
        mutationFn: async (presets) =>
            (
                await apiMutate<{ data: AdminPageRecommendedResult }>("POST", "pages/recommended", {
                    shop,
                    locale,
                    body: { presets },
                })
            ).data,
        onSuccess: () => void invalidatePages(qc),
    });
}
