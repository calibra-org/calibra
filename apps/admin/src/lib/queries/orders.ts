"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { type SdkAdminOrderListRow, toAdminOrderDetail, toAdminOrderListRow } from "#/lib/adapters/orders";
import type { OrderExportRow } from "#/lib/order-exports/api";
import { adminProxyUrl, apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { tableViewQueryToSdkQuery } from "#/lib/table-view/to-sdk-query";
import type { TableViewQuery } from "#/lib/table-view/types";
import type { AdminOrder, OrderStatus, Paginated } from "#/lib/types";

type Schemas = AdminSchemas["schemas"];

interface OrderEnvelope {
    data: Schemas["AdminOrderDetail"];
}

interface OrderListEnvelope {
    data: SdkAdminOrderListRow[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

/** Surface for the admin tab strip — `all` plus one count per backend status, plus `trashed`. */
export type OrderCountsMap = {
    all: number;
    trashed: number;
} & Record<OrderStatus, number>;

export interface OrderCountsEnvelope {
    data: OrderCountsMap;
}

/**
 * Inputs accepted by {@link useOrdersList}. `query` carries the unified TableView grammar
 * (filter / filterOr / sort / page / limit); `q` and `trashed` are the endpoint extras outside
 * the grammar — `q` is a free-text search across `billing_email`, `order_number`, and numeric
 * `id`; `trashed` flips the soft-delete scope so only deleted orders return.
 */
export interface OrdersListParams {
    query?: TableViewQuery;
    q?: string;
    trashed?: boolean;
    /** Multi-select billing-country filter — comma-joined ISO-2 codes (`"IR,DE"`). */
    country?: string;
}

/**
 * Top-level extras the orders endpoint accepts outside the TableView grammar. Keys must match the
 * controller's `compileStrict({ extras })` exactly (`apps/api/app/validators/admin/order_validator.ts`)
 * — any other key 422s. The `satisfies` on the call site flags a typo'd key at compile time.
 */
interface OrdersListExtras {
    q?: string;
    trashed?: boolean;
    country?: string;
}

const PER_PAGE_DEFAULT = 25;

/**
 * Outcome of an orders export request. Small views download straight away (`downloaded`); views
 * above the API's synchronous ceiling come back `queued` with the background export row, whose
 * progress the list then tracks until the file is ready.
 */
export type OrdersExportResult =
    | { mode: "downloaded"; total: number }
    | { mode: "queued"; total: number; export: OrderExportRow };

/** Error code `GET /orders/export` answers with when the view must be exported in the background. */
const EXPORT_QUEUE_REQUIRED = "E_EXPORT_QUEUE_REQUIRED";

interface QueueRequiredBody {
    errors?: Array<{ code?: string; total?: number }>;
}

/**
 * Exports the CURRENT filtered orders view as CSV: the same `filter[]` / `sort[]` / extras the
 * list sends, against `GET /orders/export` (page / limit are ignored server-side). Fetched rather
 * than linked so `Accept-Language` follows the panel locale — the status column is localised.
 *
 * When the API answers 409 `E_EXPORT_QUEUE_REQUIRED` (too many orders for a direct download), the
 * same query goes to `POST /orders/exports`, which queues a background export — idempotent, so a
 * second click returns the export that is already running.
 */
export function useExportOrders() {
    const locale = useLocale() as Locale;
    return useMutation<OrdersExportResult, Error, OrdersListParams>({
        mutationFn: async (params) => {
            const query: TableViewQuery = params.query ?? {
                page: 1,
                limit: PER_PAGE_DEFAULT,
                filter: [],
                filterOr: [],
                sort: [],
            };
            const sdkQuery = tableViewQueryToSdkQuery(query, {
                q: params.q,
                trashed: params.trashed === true ? true : undefined,
                country: params.country,
            } satisfies OrdersListExtras);
            const res = await fetch(adminProxyUrl("orders/export", sdkQuery), {
                headers: { "accept-language": locale, accept: "text/csv" },
            });
            if (res.status === 409) {
                const body = (await res.json().catch(() => null)) as QueueRequiredBody | null;
                const error = body?.errors?.[0];
                if (error?.code !== EXPORT_QUEUE_REQUIRED) throw new Error("orders export failed (409)");
                const queued = await apiMutate<{ data: OrderExportRow }>("POST", "orders/exports", { locale, query: sdkQuery });
                return { mode: "queued", total: Number(error.total ?? queued.data.total_rows), export: queued.data };
            }
            if (!res.ok) throw new Error(`orders export failed (${res.status})`);
            const blob = await res.blob();
            const disposition = res.headers.get("content-disposition") ?? "";
            const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "orders.csv";
            const href = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = href;
            anchor.download = filename;
            document.body.append(anchor);
            anchor.click();
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(href), 10_000);
            return { mode: "downloaded", total: Number(res.headers.get("x-export-total") ?? 0) };
        },
    });
}

/**
 * Paginated admin orders list. The query object handed to the SDK is byte-for-byte what the URL
 * holds — both derive from {@link tableViewQueryToSdkQuery}. `q` (multi-column ILIKE) and `trashed`
 * (soft-delete scope flip) are the only extras; everything else rides as `filter[]` / `sort[]`.
 */
export function useOrdersList(params: OrdersListParams = {}) {
    const locale = useLocale() as Locale;
    const query: TableViewQuery = params.query ?? { page: 1, limit: PER_PAGE_DEFAULT, filter: [], filterOr: [], sort: [] };
    const sdkQuery = tableViewQueryToSdkQuery(query, {
        q: params.q,
        trashed: params.trashed === true ? true : undefined,
        country: params.country,
    } satisfies OrdersListExtras);
    return useListQuery<OrderListEnvelope, Error, Paginated<AdminOrder>>({
        queryKey: ["admin", "orders", "list", { locale, sdkQuery }],
        queryFn: () => apiGet<OrderListEnvelope>("orders", { locale, query: sdkQuery }),
        select: (payload) => ({
            data: (payload.data ?? []).map(toAdminOrderListRow),
            meta: payload.meta ?? { page: query.page, limit: query.limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
    });
}

/**
 * The `GET orders/counts` key and fetcher, shared by the list's tab strip and the sidebar's count
 * chip so both read one cache entry. Each observer picks its own refresh cadence.
 */
export const orderCountsQuery = {
    queryKey: ["admin", "orders", "counts"] as const,
    queryFn: () => apiGet<OrderCountsEnvelope>("orders/counts", { locale: "fa" }),
};

/**
 * Tab-strip count source — single endpoint hit returning a `{ status: count }` map. Refetched on
 * an aggressive interval (15 s) so a status flip in another tab is visible without a manual
 * refresh; the API caches for 10 s so the load is bounded regardless of how many admins are open.
 */
export function useOrderCounts() {
    return useQuery<OrderCountsEnvelope, Error, OrderCountsMap>({
        ...orderCountsQuery,
        select: (payload) => payload.data,
        refetchInterval: 15_000,
        staleTime: 10_000,
    });
}

/**
 * Single order detail. Keyed by `id` only — locale lives in the query key so a language flip
 * refetches the localized payload, but the actual data shape doesn't depend on it.
 *
 * `enabled: id > 0` guards against rendering a hook before the route param resolves; this keeps
 * the empty-state path in the page component simple.
 */
export function useOrder(id: number) {
    const locale = useLocale() as Locale;
    return useQuery<OrderEnvelope, Error, AdminOrder>({
        queryKey: ["admin", "orders", "detail", id, { locale }],
        queryFn: () => apiGet<OrderEnvelope>(`orders/${id}`, { locale }),
        select: (payload) => toAdminOrderDetail(payload.data),
        enabled: id > 0,
    });
}

export interface OrderStatusTransitionInput {
    id: number;
    to_status: OrderStatus;
    reason?: string;
}

/**
 * Posts `/api/v1/admin/orders/{id}/status` through the proxy. The optimistic-update wrapper lives
 * in the order-detail view and pivots on this mutation via React Query's onMutate / onError / onSettled.
 */
export function useUpdateOrderStatus() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();

    return useMutation<OrderEnvelope, Error, OrderStatusTransitionInput, { previous?: OrderEnvelope }>({
        mutationFn: ({ id, to_status, reason }) =>
            apiMutate<OrderEnvelope>("POST", `orders/${id}/status`, {
                locale,
                body: reason !== undefined ? { to_status, reason } : { to_status },
            }),
        /**
         * Snapshot the current order envelope, optimistically patch the visible status, and stash
         * the snapshot for rollback. Note we patch the raw envelope (`data.status`) because the
         * query's `select` runs `toAdminOrderDetail` again every render.
         */
        onMutate: async ({ id, to_status }) => {
            const detailKeyMatch = { queryKey: ["admin", "orders", "detail", id] };
            await queryClient.cancelQueries(detailKeyMatch);
            const previous = queryClient.getQueryData<OrderEnvelope>(["admin", "orders", "detail", id, { locale }]);
            if (previous) {
                queryClient.setQueryData<OrderEnvelope>(["admin", "orders", "detail", id, { locale }], {
                    ...previous,
                    data: { ...previous.data, status: to_status as Schemas["AdminOrderDetail"]["status"] },
                });
            }
            return { previous };
        },
        onError: (_err, { id }, context) => {
            if (context?.previous) {
                queryClient.setQueryData(["admin", "orders", "detail", id, { locale }], context.previous);
            }
        },
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "counts"] });
            queryClient.invalidateQueries({ queryKey: ["dashboard", "orders"] });
        },
    });
}

export interface MarkShippedInput {
    id: number;
    tracking_number?: string | null;
    tracking_url?: string | null;
    carrier?: string | null;
    notify_customer?: boolean;
}

/** Stamps tracking metadata + transitions processing → completed. Idempotent for re-shipping. */
export function useMarkShipped() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, MarkShippedInput>({
        mutationFn: ({ id, ...body }) => apiMutate<OrderEnvelope>("POST", `orders/${id}/mark-shipped`, { locale, body }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "counts"] });
        },
    });
}

/**
 * Confirms the money for a cash-on-delivery / bank-transfer order was received (`POST /mark-paid`):
 * the order leaves `on_hold` for `processing` and its `payment_status` becomes `paid`. A discrete
 * commit, so it writes immediately; the API answers a repeat with the unchanged order.
 */
export interface MarkPaidInput {
    id: number;
    /** The bank reference of a transfer (or the courier's receipt number for cash on delivery). */
    reference?: string | null;
    /** When the money arrived, if not now (ISO). */
    paid_at?: string | null;
}

export function useMarkPaid() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, MarkPaidInput>({
        mutationFn: ({ id, reference, paid_at }) => {
            const body: Record<string, string> = {};
            if (reference !== undefined && reference !== null && reference.trim() !== "") body.reference = reference.trim();
            if (paid_at !== undefined && paid_at !== null) body.paid_at = paid_at;
            return apiMutate<OrderEnvelope>("POST", `orders/${id}/mark-paid`, {
                locale,
                body: Object.keys(body).length > 0 ? body : undefined,
            });
        },
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "counts"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "timeline", id] });
            queryClient.invalidateQueries({ queryKey: ["dashboard", "orders"] });
        },
    });
}

/** Async re-send. Returns 202 with `{ order_id, queued }` — toast on success, no cache flip. */
export function useResendConfirmation() {
    const locale = useLocale() as Locale;
    return useMutation<{ data: { order_id: number; queued: boolean } }, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate("POST", `orders/${id}/resend-confirmation`, { locale }),
    });
}

export interface CreateOrderNoteInput {
    order_id: number;
    body: string;
    visibility: "internal" | "customer";
    send_email?: boolean;
}

interface NoteEnvelope {
    data: {
        id: number;
        body: string;
        visibility: "internal" | "customer";
        author_user_id: number | null;
        author_name?: string | null;
        created_at: string;
    };
}

/** Appends an internal or customer-visible note to the order's timeline. */
export function useAddOrderNote() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<NoteEnvelope, Error, CreateOrderNoteInput>({
        mutationFn: ({ order_id, ...body }) => apiMutate<NoteEnvelope>("POST", `orders/${order_id}/notes`, { locale, body }),
        onSettled: (_data, _err, { order_id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "notes", order_id] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "timeline", order_id] });
        },
    });
}

export interface RefundLineInput {
    order_line_item_id: number;
    quantity: number;
    refund_amount_minor?: number | null;
    refund_tax_minor?: number | null;
}

export interface CreateRefundInput {
    order_id: number;
    amount_minor?: number | null;
    line_items?: RefundLineInput[];
    reason?: string | null;
    restock_requested?: boolean;
}

interface RefundEnvelope {
    data: {
        id: number;
        order_id: number;
        refund_number: number;
        amount_minor: number;
        reason: string | null;
        processed_at: string | null;
    };
}

/** Issues a full or partial refund through {@link RefundService}. */
export function useCreateRefund() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<RefundEnvelope, Error, CreateRefundInput>({
        mutationFn: ({ order_id, ...body }) => apiMutate<RefundEnvelope>("POST", `orders/${order_id}/refunds`, { locale, body }),
        onSettled: (_data, _err, { order_id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", order_id] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "refunds", order_id] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "counts"] });
        },
    });
}

/** Who wrote a note, issued a refund or changed a status. */
export interface OrderActorPayload {
    kind: "user" | "customer" | "system";
    id: number | null;
    name: string | null;
}

export interface OrderNoteRow {
    id: number;
    body: string;
    visibility: "internal" | "customer";
    author_user_id: number | null;
    actor?: OrderActorPayload;
    /** `refund_service` on refunds booked before the refund became its own record. */
    source?: string | null;
    created_at: string;
}

/** Notes list for the order's activity. Both visibilities; the feed labels each. */
export function useOrderNotes(orderId: number) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: OrderNoteRow[] }, Error>({
        queryKey: ["admin", "orders", "notes", orderId, { locale }],
        queryFn: () => apiGet(`orders/${orderId}/notes?limit=100`, { locale }),
        enabled: orderId > 0,
    });
}

/** Deletes a note from the order's activity (after the feed's confirm). */
export function useDeleteOrderNote() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<void, Error, { order_id: number; note_id: number }>({
        mutationFn: ({ order_id, note_id }) => apiMutate("DELETE", `orders/${order_id}/notes/${note_id}`, { locale }),
        onSettled: (_data, _err, { order_id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "notes", order_id] });
        },
    });
}

export interface OrderRefundRow {
    id: number;
    refund_number: number;
    amount_minor: number;
    tax_amount_minor?: number;
    reason: string | null;
    processed_at: string | null;
    refunded_by_user_id: number | null;
    refunded_by?: OrderActorPayload;
    restock_requested: boolean;
    gateway_refund_id?: string | null;
    /** The PSP's answer: `ok`, or why it could not refund (cash on delivery and transfers have no PSP). */
    gateway_refund?: { ok: boolean; error_code: string | null } | null;
    line_items?: { id: number; order_line_item_id: number; quantity: number; refund_amount_minor: number }[];
}

/** Refunds list for the payment card, the refund dialog's remaining quantities and the activity. */
export function useOrderRefunds(orderId: number) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: OrderRefundRow[] }, Error>({
        queryKey: ["admin", "orders", "refunds", orderId, { locale }],
        queryFn: () => apiGet(`orders/${orderId}/refunds?limit=100`, { locale }),
        enabled: orderId > 0,
    });
}

/** The SMS / email deliveries the messaging engine sent for one order (the activity's message rows). */
export interface OrderMessageRow {
    id: number;
    channel: "sms" | "email";
    type: string;
    status: string;
    created_at: string | null;
    sent_at: string | null;
    delivered_at: string | null;
    failed_at: string | null;
}

export function useOrderMessages(orderId: number) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: OrderMessageRow[] }, Error>({
        queryKey: ["admin", "orders", "messages", orderId, { locale }],
        queryFn: () =>
            apiGet(`messages`, {
                locale,
                query: { "filter[]": ["entity_kind:eq:order", `entity_id:eq:${orderId}`], limit: 50 },
            }),
        enabled: orderId > 0,
    });
}

/** Returns opened against this order (activity rows linking to each return). */
export interface OrderReturnRow {
    id: number;
    return_number: number;
    status: string;
    requested_at: string | null;
}

export function useOrderReturns(orderId: number) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: OrderReturnRow[] }, Error>({
        queryKey: ["admin", "orders", "returns", orderId, { locale }],
        queryFn: () =>
            apiGet(`returns`, {
                locale,
                query: { tab: "all", limit: 20, "filter[]": [`order_id:eq:${orderId}`] },
            }),
        enabled: orderId > 0,
    });
}

export interface DeleteOrderInput {
    id: number;
}

export function useDeleteOrder() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<void, Error, DeleteOrderInput>({
        mutationFn: ({ id }) => apiMutate("DELETE", `orders/${id}`, { locale }),
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "counts"] });
        },
    });
}

export interface BulkUpdateOrdersInput {
    /** Status patches — batched in chunks of 10 so a single click on "Mark 500 processing" is responsive. */
    statusChanges?: Array<{ id: number; to_status: OrderStatus; reason?: string }>;
    /** IDs to soft-delete via the batch endpoint. */
    deleteIds?: number[];
}

/**
 * Bulk action runner. The batch endpoint handles soft-delete in a single call; status changes
 * need one POST per order (the state machine validates per row), so we chunk them concurrently
 * but keep the chunk size small enough to avoid swamping the proxy.
 */
export function useBulkUpdateOrders() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<void, Error, BulkUpdateOrdersInput>({
        mutationFn: async ({ statusChanges, deleteIds }) => {
            if (deleteIds && deleteIds.length > 0) {
                await apiMutate("POST", "orders/batch", { locale, body: { delete: deleteIds } });
            }
            if (statusChanges && statusChanges.length > 0) {
                const chunkSize = 5;
                for (let i = 0; i < statusChanges.length; i += chunkSize) {
                    const slice = statusChanges.slice(i, i + chunkSize);
                    await Promise.all(
                        slice.map((change) =>
                            apiMutate("POST", `orders/${change.id}/status`, {
                                locale,
                                body: change.reason
                                    ? { to_status: change.to_status, reason: change.reason }
                                    : { to_status: change.to_status },
                            }),
                        ),
                    );
                }
            }
        },
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "counts"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail"] });
        },
    });
}

export interface CreateOrderInput {
    customer_id?: number | null;
    billing_address: {
        first_name: string;
        last_name: string;
        company?: string | null;
        address_line_1: string;
        address_line_2?: string | null;
        city: string;
        region_id?: number | null;
        region_text?: string | null;
        postcode?: string | null;
        country: string;
        phone?: string | null;
        email?: string | null;
    };
    shipping_address?: CreateOrderInput["billing_address"];
    payment_gateway_id: number;
    customer_note?: string | null;
    lines: { product_id: number; variation_id?: number | null; quantity: number }[];
}

export function useCreateOrder() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, CreateOrderInput>({
        mutationFn: (body) => apiMutate<OrderEnvelope>("POST", "orders", { locale, body }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "counts"] });
        },
    });
}

/* -------------------------------------------------------------------------- */
/*  Phase 2 — order editor mutations                                          */
/*  Each hook owns its own invalidation of the affected resource so the       */
/*  detail page never has to chain `await Promise.all([refetchA, refetchB])`. */
/* -------------------------------------------------------------------------- */

export interface AddressUpdateInput {
    id: number;
    kind: "billing" | "shipping";
    address: {
        first_name: string;
        last_name: string;
        company?: string | null;
        address_line_1: string;
        address_line_2?: string | null;
        city: string;
        region_id?: number | null;
        region_text?: string | null;
        postcode?: string | null;
        country: string;
        phone?: string | null;
        email?: string | null;
        national_id?: string | null;
        customer_note?: string | null;
    };
}

export function useUpdateOrderAddress() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, AddressUpdateInput>({
        mutationFn: ({ id, kind, address }) =>
            apiMutate<OrderEnvelope>("PATCH", `orders/${id}/addresses/${kind}`, { locale, body: address }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export interface AddLineItemInput {
    id: number;
    product_id: number;
    variation_id?: number | null;
    quantity: number;
    price_override_minor?: number | null;
}

export function useAddOrderLineItem() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, AddLineItemInput>({
        mutationFn: ({ id, ...body }) => apiMutate<OrderEnvelope>("POST", `orders/${id}/line-items`, { locale, body }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export interface UpdateLineItemInput {
    id: number;
    line_id: number;
    quantity?: number;
    price_override_minor?: number | null;
    name?: string;
}

export function useUpdateOrderLineItem() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, UpdateLineItemInput>({
        mutationFn: ({ id, line_id, ...body }) =>
            apiMutate<OrderEnvelope>("PATCH", `orders/${id}/line-items/${line_id}`, { locale, body }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export function useDeleteOrderLineItem() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, { id: number; line_id: number }>({
        mutationFn: ({ id, line_id }) => apiMutate<OrderEnvelope>("DELETE", `orders/${id}/line-items/${line_id}`, { locale }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export interface AddFeeInput {
    id: number;
    title: string;
    amount_minor: number;
    taxable?: boolean;
    tax_class_id?: number | null;
}

export function useAddOrderFee() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, AddFeeInput>({
        mutationFn: ({ id, ...body }) => apiMutate<OrderEnvelope>("POST", `orders/${id}/fee-lines`, { locale, body }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export function useDeleteOrderFee() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, { id: number; fee_id: number }>({
        mutationFn: ({ id, fee_id }) => apiMutate<OrderEnvelope>("DELETE", `orders/${id}/fee-lines/${fee_id}`, { locale }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export interface AddShippingLineInput {
    id: number;
    method_code: string;
    title: string;
    total_minor: number;
    tax_class_id?: number | null;
}

export function useAddOrderShippingLine() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, AddShippingLineInput>({
        mutationFn: ({ id, ...body }) => apiMutate<OrderEnvelope>("POST", `orders/${id}/shipping-lines`, { locale, body }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export interface UpdateShippingLineInput {
    id: number;
    line_id: number;
    method_code?: string;
    title?: string;
    total_minor?: number;
    tax_class_id?: number | null;
}

export function useUpdateOrderShippingLine() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, UpdateShippingLineInput>({
        mutationFn: ({ id, line_id, ...body }) =>
            apiMutate<OrderEnvelope>("PATCH", `orders/${id}/shipping-lines/${line_id}`, { locale, body }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export function useDeleteOrderShippingLine() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, { id: number; line_id: number }>({
        mutationFn: ({ id, line_id }) => apiMutate<OrderEnvelope>("DELETE", `orders/${id}/shipping-lines/${line_id}`, { locale }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export function useApplyOrderCoupon() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, { id: number; code: string }>({
        mutationFn: ({ id, code }) => apiMutate<OrderEnvelope>("POST", `orders/${id}/coupons`, { locale, body: { code } }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export function useRemoveOrderCoupon() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, { id: number; code: string }>({
        mutationFn: ({ id, code }) =>
            apiMutate<OrderEnvelope>("DELETE", `orders/${id}/coupons/${encodeURIComponent(code)}`, { locale }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export interface RecalculateTotalsPreview {
    itemsTotal: number;
    itemsTaxTotal: number;
    shippingTotal: number;
    shippingTaxTotal: number;
    feesTotal: number;
    feesTaxTotal: number;
    discountTotal: number;
    discountTaxTotal: number;
    taxTotal: number;
    grandTotal: number;
}

interface RecalculatePreviewEnvelope {
    data: { preview: RecalculateTotalsPreview; current: RecalculateTotalsPreview };
}

export function useRecalculateOrderTotals() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope | RecalculatePreviewEnvelope, Error, { id: number; preview?: boolean }>({
        mutationFn: ({ id, preview }) =>
            apiMutate("POST", `orders/${id}/recalculate-totals`, {
                locale,
                body: preview === true ? { preview: true } : {},
            }),
        onSettled: (_data, _err, { id, preview }) => {
            if (preview === true) return;
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export interface UpdateOrderHeaderInput {
    id: number;
    created_at?: string;
    customer_id?: number | null;
    billing_email?: string | null;
    is_locked?: boolean;
}

export function useUpdateOrderHeader() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, UpdateOrderHeaderInput>({
        mutationFn: ({ id, ...body }) => apiMutate<OrderEnvelope>("PATCH", `orders/${id}/header`, { locale, body }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

/** The order page's customer card (`GET orders/:id/customer-stats`). */
export interface CustomerStats {
    /** Every placed order (not drafts, not cancelled). */
    orders_count: number;
    /** Orders whose money was received, BASE-minor. */
    paid_total_minor: number;
    /** The first placed order («مشتری از مهر ۱۴۰۴»); `null` for a guest. */
    first_order_at: string | null;
    lifetime_order_count: number;
    lifetime_revenue_minor: number;
    average_order_value_minor: number;
}

export function useOrderCustomerStats(orderId: number) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: CustomerStats }, Error, CustomerStats>({
        queryKey: ["admin", "orders", "customer-stats", orderId, { locale }],
        queryFn: () => apiGet(`orders/${orderId}/customer-stats`, { locale }),
        select: (payload) => payload.data,
        enabled: orderId > 0,
        staleTime: 60_000,
    });
}

export function useUpsertOrderMeta() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, { id: number; key: string; value: string }>({
        mutationFn: ({ id, key, value }) =>
            apiMutate<OrderEnvelope>("PATCH", `orders/${id}/meta`, { locale, body: { key, value } }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

export function useDeleteOrderMeta() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<OrderEnvelope, Error, { id: number; key: string }>({
        mutationFn: ({ id, key }) =>
            apiMutate<OrderEnvelope>("DELETE", `orders/${id}/meta/${encodeURIComponent(key)}`, { locale }),
        onSettled: (_data, _err, { id }) => {
            queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
        },
    });
}

/** A product picked for an order line: its price, and its versions when it is a variable product. */
export interface OrderProductPick {
    id: number;
    name: string;
    sku: string | null;
    imageUrl: string | null;
    /** What it sells at today (sale price when on sale), minor units. */
    price: number;
    variations: {
        id: number;
        label: string | null;
        sku: string | null;
        price: number;
        status: string;
    }[];
}

interface PickSummaryRow {
    id: number;
    name: string | null;
    sku: string | null;
    featured_image_url: string | null;
    regular_price: number | null;
    sale_price: number | null;
}

interface PickVariationRow {
    id: number;
    sku: string | null;
    regular_price: number | null;
    sale_price: number | null;
    effective_price?: number | null;
    status?: string;
    variant_label?: string | null;
    label?: string | null;
}

/**
 * Everything the items editor needs to add a product: its current price and, for a variable product,
 * its versions (the owner picks one). The two reads run side by side.
 */
export function useOrderProductPick(productId: number | null) {
    const locale = useLocale() as Locale;
    return useQuery<OrderProductPick | null, Error>({
        queryKey: ["admin", "orders", "product-pick", productId, { locale }],
        enabled: productId !== null && productId > 0,
        queryFn: async () => {
            const [summary, variations] = await Promise.all([
                apiGet<{ data: PickSummaryRow[] }>("products", {
                    locale,
                    query: { ids: String(productId), limit: 1, view: "summary" },
                }),
                apiGet<{ data: PickVariationRow[] }>(`products/${productId}/variations`, { locale }).catch(() => ({ data: [] })),
            ]);
            const row = summary.data?.[0];
            if (row === undefined) return null;
            return {
                id: row.id,
                name: row.name ?? `#${row.id}`,
                sku: row.sku,
                imageUrl: row.featured_image_url,
                price: Number(row.sale_price ?? row.regular_price ?? 0),
                variations: (variations.data ?? [])
                    .filter((variation) => variation.status !== "archived")
                    .map((variation) => ({
                        id: Number(variation.id),
                        label: variation.variant_label ?? variation.label ?? null,
                        sku: variation.sku,
                        price: Number(
                            variation.effective_price ??
                                variation.sale_price ??
                                variation.regular_price ??
                                row.regular_price ??
                                0,
                        ),
                        status: variation.status ?? "active",
                    })),
            };
        },
    });
}
