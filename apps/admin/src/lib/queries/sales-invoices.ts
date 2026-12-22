"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { adminProxyUrl, apiGet, apiMutate, ProxyError } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";
import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import type { Paginated } from "#/lib/types";

type Schemas = AdminSchemas["schemas"];

export type SalesInvoice = Schemas["SalesInvoice"];
export type SalesInvoiceSummary = Schemas["SalesInvoiceSummary"];
export type SalesInvoiceLine = Schemas["SalesInvoiceLine"];
export type SalesInvoiceKind = Schemas["SalesInvoiceKind"];
export type SalesInvoiceState = Schemas["SalesInvoiceState"];
export type SalesInvoiceWarning = Schemas["SalesInvoiceWarning"];
export type SalesInvoiceWriteRequest = Schemas["SalesInvoiceWriteRequest"];
export type SalesInvoiceSendRequest = Schemas["SalesInvoiceSendRequest"];
export type SalesInvoiceSendResult = Schemas["SalesInvoiceSendResult"];
export type SalesInvoiceLink = Schemas["SalesInvoiceLink"];
export type SalesInvoiceEvent = Schemas["SalesInvoiceEvent"];
export type SalesInvoiceVersion = Schemas["SalesInvoiceVersion"];
export type SalesInvoiceSettings = Schemas["SalesInvoiceSettings"];
export type SalesInvoicePdfTemplate = Schemas["SalesInvoicePdfTemplate"];
/** The layouts, in the order the export sheet and the settings page offer them. */
export const SALES_INVOICE_PDF_TEMPLATES = ["modern", "official"] as const satisfies readonly SalesInvoicePdfTemplate[];
export type SalesInvoiceSettingsUpdate = Schemas["SalesInvoiceSettingsUpdate"];
export type SalesInvoiceCounts = Schemas["SalesInvoiceCounts"];
export type SalesInvoiceCustomerMatch = NonNullable<Schemas["SalesInvoiceCustomerMatch"]["customer"]>;

/** The list's tabs: the stored status combined with the expiry (`docs/invoices.md` §6.2). */
export const SALES_INVOICE_TABS = ["all", "draft", "open", "expired", "paid", "cancelled"] as const;
export type SalesInvoiceTab = (typeof SALES_INVOICE_TABS)[number];

const ROOT = ["admin", "sales-invoices"] as const;
const detailKey = (id: number | null, locale: Locale) => [...ROOT, "detail", id, { locale }] as const;

/** An open document is read again this often while the page is visible, so «پرداخت شد» shows up by itself. */
const LIVE_REFETCH_MS = 20_000;

interface ListEnvelope {
    data: SalesInvoiceSummary[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

export interface SalesInvoicesListParams {
    query: TableViewQuery;
    q?: string;
    tab?: SalesInvoiceTab;
}

export function useSalesInvoicesList({ query, q, tab }: SalesInvoicesListParams) {
    const locale = useLocale() as Locale;
    const sdkQuery = tableViewQueryToSdkQuery(query, { q, tab: tab === "all" ? undefined : tab });
    return useListQuery<ListEnvelope, Error, Paginated<SalesInvoiceSummary>>({
        queryKey: [...ROOT, "list", { locale, sdkQuery }],
        queryFn: () => apiGet<ListEnvelope>("sales-invoices", { locale, query: sdkQuery }),
        select: (payload) => ({
            data: payload.data ?? [],
            meta: payload.meta ?? { page: query.page, limit: query.limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
    });
}

/** The tab counts under the list's own filters and search (never the tab itself). */
export function useSalesInvoiceCounts(filter: TableViewQuery["filter"], q?: string) {
    const locale = useLocale() as Locale;
    const sdkQuery = tableViewQueryToSdkQuery({ page: 1, limit: 1, filter, filterOr: [], sort: [] }, { q });
    return useQuery<{ data: SalesInvoiceCounts }, Error, SalesInvoiceCounts>({
        queryKey: [...ROOT, "counts", { locale, sdkQuery }],
        queryFn: () => apiGet("sales-invoices/counts", { locale, query: sdkQuery }),
        select: (payload) => payload.data,
        staleTime: 30_000,
    });
}

/** Whether an open document should keep polling: only while the customer can still act on it. */
export function isLiveInvoice(invoice: Pick<SalesInvoice, "state"> | undefined): boolean {
    return invoice?.state === "open" || invoice?.state === "paying";
}

export function useSalesInvoice(id: number | null, { live = false }: { live?: boolean } = {}) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: SalesInvoice }, Error, SalesInvoice>({
        queryKey: detailKey(id, locale),
        queryFn: ({ signal }) => apiGet(`sales-invoices/${id}`, { locale, signal }),
        select: (payload) => payload.data,
        enabled: id !== null,
        refetchOnWindowFocus: live,
        refetchInterval: (query) => (live && isLiveInvoice(query.state.data?.data) ? LIVE_REFETCH_MS : false),
        refetchIntervalInBackground: false,
    });
}

const EVENTS_LIMIT = 100;

export function useSalesInvoiceEvents(id: number, version: string | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: SalesInvoiceEvent[] }, Error, SalesInvoiceEvent[]>({
        /** `version` (the document's `updated_at`) makes a refreshed document refresh its history. */
        queryKey: [...ROOT, "events", id, { locale, version }],
        queryFn: ({ signal }) => apiGet(`sales-invoices/${id}/events`, { locale, signal, query: { limit: EVENTS_LIMIT } }),
        select: (payload) => payload.data,
        placeholderData: (previous) => previous,
    });
}

export function useSalesInvoiceVersion(id: number | null, version: number | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: SalesInvoiceVersion }, Error, SalesInvoiceVersion>({
        queryKey: [...ROOT, "version", id, version, { locale }],
        queryFn: ({ signal }) => apiGet(`sales-invoices/${id}/versions/${version}`, { locale, signal }),
        select: (payload) => payload.data,
        enabled: id !== null && version !== null,
        staleTime: Number.POSITIVE_INFINITY,
    });
}

/** Who holds this mobile in the shop (a read: nothing is created). `phone` is `09…`, or `null` to stay idle. */
export function useSalesInvoiceCustomerMatch(phone: string | null) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: Schemas["SalesInvoiceCustomerMatch"] }, Error, SalesInvoiceCustomerMatch | null>({
        queryKey: [...ROOT, "customer-match", phone, { locale }],
        queryFn: ({ signal }) => apiGet("sales-invoices/customer-match", { locale, signal, query: { phone } }),
        select: (payload) => payload.data.customer,
        enabled: phone !== null,
        staleTime: 60_000,
    });
}

/** Seeds the detail cache with a write's answer and refreshes everything derived from it. */
function useSettleInvoice() {
    const locale = useLocale() as Locale;
    const client = useQueryClient();
    return (invoice: SalesInvoice) => {
        client.setQueryData(detailKey(invoice.id, locale), { data: invoice });
        for (const part of ["list", "counts", "events"]) void client.invalidateQueries({ queryKey: [...ROOT, part] });
    };
}

export function useCreateSalesInvoice() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const settle = useSettleInvoice();
    return useMutation({
        mutationFn: (body: SalesInvoiceWriteRequest) =>
            apiMutate<{ data: SalesInvoice }>("POST", "sales-invoices", { shop, locale, body }),
        onSuccess: ({ data }) => settle(data),
    });
}

export function useUpdateSalesInvoice() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const settle = useSettleInvoice();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: SalesInvoiceWriteRequest }) =>
            apiMutate<{ data: SalesInvoice }>("PUT", `sales-invoices/${id}`, { shop, locale, body }),
        onSuccess: ({ data }) => settle(data),
    });
}

export function useDeleteSalesInvoice() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const client = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => apiMutate<unknown>("DELETE", `sales-invoices/${id}`, { shop, locale }),
        onSuccess: () => {
            for (const part of ["list", "counts"]) void client.invalidateQueries({ queryKey: [...ROOT, part] });
        },
    });
}

/** A document action that answers the document (`duplicate`, `cancel`, `check-payment`). */
function useInvoiceAction<TBody extends object | undefined = undefined>(action: string) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const settle = useSettleInvoice();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body?: TBody }) =>
            apiMutate<{ data: SalesInvoice }>("POST", `sales-invoices/${id}/${action}`, { shop, locale, body }),
        onSuccess: ({ data }) => settle(data),
    });
}

export const useDuplicateSalesInvoice = () => useInvoiceAction("duplicate");
export const useCancelSalesInvoice = () => useInvoiceAction<Schemas["SalesInvoiceCancelRequest"]>("cancel");
export const useCheckSalesInvoicePayment = () => useInvoiceAction("check-payment");

/** A document action that answers the link too (`send`, `renew`, `rotate-link`). */
function useInvoiceLinkAction<TBody extends object | undefined = undefined>(action: string) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const settle = useSettleInvoice();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body?: TBody }) =>
            apiMutate<SalesInvoiceSendResult>("POST", `sales-invoices/${id}/${action}`, { shop, locale, body }),
        onSuccess: ({ data }) => settle(data),
    });
}

export const useSendSalesInvoice = () => useInvoiceLinkAction<SalesInvoiceSendRequest>("send");
export const useRenewSalesInvoice = () => useInvoiceLinkAction<Schemas["SalesInvoiceRenewRequest"]>("renew");
export const useRotateSalesInvoiceLink = () => useInvoiceLinkAction("rotate-link");

/** The payable link, a credential: read on demand for a copy, never kept in the query cache. */
export function useFetchSalesInvoiceLink() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return async (id: number) => (await apiGet<{ data: SalesInvoiceLink }>(`sales-invoices/${id}/link`, { locale, shop })).data;
}

/** The document's printed PDF (a new tab); `version` prints what the customer saw at that version. */
/** Without a template the API prints the shop's default (`pdf_template`). */
export function salesInvoicePdfUrl(id: number, shop?: string, template?: SalesInvoicePdfTemplate): string {
    return adminProxyUrl(`sales-invoices/${id}/pdf`, template === undefined ? undefined : { template }, shop);
}

const SETTINGS_KEY = [...ROOT, "settings"] as const;

export function useSalesInvoiceSettings() {
    const locale = useLocale() as Locale;
    return useQuery<{ data: SalesInvoiceSettings }, Error, SalesInvoiceSettings>({
        queryKey: [...SETTINGS_KEY, { locale }],
        queryFn: ({ signal }) => apiGet("settings/sales-invoices", { locale, signal }),
        select: (payload) => payload.data,
        staleTime: 5 * 60_000,
    });
}

export function useUpdateSalesInvoiceSettings() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const client = useQueryClient();
    return useMutation({
        mutationFn: (body: SalesInvoiceSettingsUpdate) =>
            apiMutate<{ data: SalesInvoiceSettings }>("PATCH", "settings/sales-invoices", { shop, locale, body }),
        onSuccess: (payload) => client.setQueryData([...SETTINGS_KEY, { locale }], payload),
    });
}

/** The API's stable refusal code (`E_SALES_INVOICE_VERSION_CONFLICT`, …), when the answer carried one. */
export function salesInvoiceErrorCode(error: unknown): string | null {
    if (!(error instanceof ProxyError)) return null;
    const body = error.body as { errors?: { code?: unknown }[] } | undefined;
    const code = body?.errors?.[0]?.code;
    return typeof code === "string" ? code : null;
}
