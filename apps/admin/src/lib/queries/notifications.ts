"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type InfiniteData, type QueryClient, type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useEffect } from "react";

import { useShopSlug } from "#/lib/shop/shop-context";
import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import { getTransmit } from "#/lib/transmit";
import type { Paginated } from "#/lib/types";

import { apiGet, apiMutate } from "./api-client";
import { useInfiniteListQuery } from "./infinite-list-query";
import { useListQuery } from "./list-query";

export type AdminNotification = AdminSchemas["schemas"]["AdminNotification"];
type NotificationsMeta = AdminSchemas["schemas"]["AdminNotificationsMeta"];

/** One page of the bell list; `meta` also carries the badge count and the live channel. */
export interface NotificationsPage {
    data: AdminNotification[];
    meta: NotificationsMeta;
}

export type AdminNotificationCounts = AdminSchemas["schemas"]["AdminNotificationCounts"];
export type NotificationBulkAction = AdminSchemas["schemas"]["AdminNotificationBulkInput"]["action"];

type NotificationsCache = InfiniteData<NotificationsPage, number>;

/** Every notifications query (bell, page list, counts) starts here, so one invalidation refreshes them all. */
const KEY = ["admin", "notifications"] as const;
/** The bell's infinite list. */
const BELL_KEY = [...KEY, "list"] as const;
/** The notifications page's table. */
const TABLE_KEY = [...KEY, "table"] as const;
/** One page of the bell. "Load more" appends the next page; the popover never renders hundreds at once. */
export const NOTIFICATIONS_PAGE_SIZE = 20;

const notificationId = (item: AdminNotification) => item.id;

/**
 * The bell's notifications, newest first, one page at a time, plus the badge count
 * (`meta.unread`) and the live channel (`meta.channel`) from the first page. Polls every two
 * minutes as a fallback for when the SSE stream is down.
 */
export function useNotifications() {
    const locale = useLocale() as Locale;
    const query = useInfiniteListQuery<AdminNotification>({
        queryKey: [...BELL_KEY, { locale }],
        pageSize: NOTIFICATIONS_PAGE_SIZE,
        fetchPage: ({ page, limit, signal }) =>
            apiGet<NotificationsPage>("notifications", { locale, signal, query: { page, limit } }),
        getId: notificationId,
        refetchInterval: 120_000,
        staleTime: 15_000,
    });
    const first = query.data?.pages[0] as NotificationsPage | undefined;
    return { ...query, unread: first?.meta.unread ?? 0, channel: first?.meta.channel };
}

/** One cached page of the notifications page's table (the raw envelope, before `select`). */
interface TableEnvelope {
    data: AdminNotification[];
    meta?: Paginated<AdminNotification>["meta"];
}

type NotificationCacheEntry = NotificationsCache | TableEnvelope | AdminNotificationCounts;
type Snapshots = Array<[QueryKey, NotificationCacheEntry | undefined]>;

/**
 * Apply `update` to every cached bell page and `updateRows` to every cached table page; returns the
 * snapshots (counts included, so a rollback restores the tabs too).
 */
function patchNotificationCaches(
    queryClient: QueryClient,
    update: (page: NotificationsPage) => NotificationsPage,
    updateRows: (rows: AdminNotification[]) => AdminNotification[] = (rows) => update({ data: rows, meta: EMPTY_META }).data,
): Snapshots {
    const snapshots = queryClient.getQueriesData<NotificationCacheEntry>({ queryKey: KEY });
    for (const [key, snapshot] of queryClient.getQueriesData<NotificationsCache>({ queryKey: BELL_KEY })) {
        if (snapshot === undefined || !Array.isArray(snapshot.pages)) continue;
        queryClient.setQueryData<NotificationsCache>(key, { ...snapshot, pages: snapshot.pages.map(update) });
    }
    for (const [key, snapshot] of queryClient.getQueriesData<TableEnvelope>({ queryKey: TABLE_KEY })) {
        if (snapshot === undefined || !Array.isArray(snapshot.data)) continue;
        queryClient.setQueryData<TableEnvelope>(key, { ...snapshot, data: updateRows(snapshot.data) });
    }
    return snapshots;
}

/** Restore what {@link patchNotificationCaches} returned. */
function restoreNotificationCaches(queryClient: QueryClient, snapshots: Snapshots | undefined) {
    for (const [key, value] of snapshots ?? []) queryClient.setQueryData(key, value);
}

const EMPTY_META = { page: 1, limit: 0, total: 0, lastPage: 1, unread: 0 } as unknown as NotificationsMeta;

/** Whether any cached copy of notification `id` is unread (the bell or the table). */
function isCachedUnread(queryClient: QueryClient, id: number): boolean {
    const bell = queryClient
        .getQueriesData<NotificationsCache>({ queryKey: BELL_KEY })
        .some(([, cache]) => cache?.pages?.some((page) => page.data.some((n) => n.id === id && n.read_at === null)));
    if (bell) return true;
    return queryClient
        .getQueriesData<TableEnvelope>({ queryKey: TABLE_KEY })
        .some(([, cache]) => cache?.data?.some((n) => n.id === id && n.read_at === null));
}

/** Mark one notification read; optimistic so the dot and badge drop instantly. */
export function useMarkNotificationRead() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<unknown, Error, { id: number }, { previous: Snapshots }>({
        mutationFn: ({ id }) => apiMutate("POST", `notifications/${id}/read`, { shop, locale }),
        onMutate: async ({ id }) => {
            await queryClient.cancelQueries({ queryKey: KEY });
            const now = new Date().toISOString();
            if (!isCachedUnread(queryClient, id)) return { previous: [] };
            const previous = patchNotificationCaches(queryClient, (page) => ({
                data: page.data.map((n) => (n.id === id ? { ...n, read_at: now } : n)),
                meta: { ...page.meta, unread: Math.max(0, page.meta.unread - 1) },
            }));
            return { previous };
        },
        onError: (_error, _input, context) => restoreNotificationCaches(queryClient, context?.previous),
        onSettled: () => void queryClient.invalidateQueries({ queryKey: KEY }),
    });
}

/** Mark everything read — a discrete action, written immediately. */
export function useMarkAllNotificationsRead() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: { updated: number } }, Error, void>({
        mutationFn: () => apiMutate("POST", "notifications/read-all", { shop, locale }),
        onSuccess: () => {
            const now = new Date().toISOString();
            patchNotificationCaches(queryClient, (page) => ({
                data: page.data.map((n) => (n.read_at === null ? { ...n, read_at: now } : n)),
                meta: { ...page.meta, unread: 0 },
            }));
        },
        onSettled: () => void queryClient.invalidateQueries({ queryKey: KEY }),
    });
}

/** The notifications page's tabs, in strip order. */
export const NOTIFICATION_TABS = ["all", "unread", "read"] as const;
export type NotificationTab = (typeof NOTIFICATION_TABS)[number];

/**
 * The kinds the page's type filter offers: each groups the notification types it stands for (the
 * AI group covers every `ai.*` type, so a new one is filtered with its siblings).
 */
export const NOTIFICATION_KINDS = {
    orders: ["order.placed"],
    invoices: ["sales_invoice.paid", "sales_invoice.stock_blocked"],
    stock: ["product.low_stock"],
    reviews: ["review.pending"],
    returns: ["return.requested"],
    files: ["import.finished", "export.finished"],
    ai: [
        "ai.connected",
        "ai.approval_requested",
        "ai.approval_decided",
        "ai.connection_revoked",
        "ai.personal_token_created",
        "ai.budget_hit",
    ],
    support: ["support.replied", "support.awaiting_you", "support.solved", "support.incident_update", "support.feature_shipped"],
} as const satisfies Record<string, readonly string[]>;
export type NotificationKind = keyof typeof NOTIFICATION_KINDS;
export const NOTIFICATION_KIND_KEYS = Object.keys(NOTIFICATION_KINDS) as NotificationKind[];

/** The page's filters (tab, kinds, search) as the API's TableView filters + extras. */
export interface NotificationTableParams {
    query: TableViewQuery;
    tab: NotificationTab;
    kinds: readonly NotificationKind[];
    q: string;
}

function typeFilter(kinds: readonly NotificationKind[]): TableViewQuery["filter"] {
    const types = kinds.flatMap((kind) => NOTIFICATION_KINDS[kind] ?? []);
    return types.length === 0 ? [] : [{ field: "type", op: "in", value: types }];
}

function readFilter(tab: NotificationTab): TableViewQuery["filter"] {
    if (tab === "unread") return [{ field: "read_at", op: "isnull", value: null }];
    if (tab === "read") return [{ field: "read_at", op: "notnull", value: null }];
    return [];
}

function search(q: string): { q?: string } {
    const trimmed = q.trim();
    return trimmed === "" ? {} : { q: trimmed };
}

/** The notifications page's table: one page of the signed-in member's notifications. */
export function useNotificationTable({ query, tab, kinds, q }: NotificationTableParams) {
    const locale = useLocale() as Locale;
    const sdkQuery = tableViewQueryToSdkQuery(
        { ...query, filter: [...query.filter, ...typeFilter(kinds), ...readFilter(tab)] },
        search(q),
    );
    return useListQuery<TableEnvelope, Error, Paginated<AdminNotification>>({
        queryKey: [...TABLE_KEY, { locale, sdkQuery }],
        queryFn: ({ signal }) => apiGet<TableEnvelope>("notifications", { locale, query: sdkQuery, signal }),
        select: (payload) => ({
            data: payload.data ?? [],
            meta: payload.meta ?? { page: query.page, limit: query.limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
    });
}

/** The tabs' counts under the page's other filters (kinds, search). */
export function useNotificationCounts({ kinds, q }: { kinds: readonly NotificationKind[]; q: string }) {
    const locale = useLocale() as Locale;
    const filter = typeFilter(kinds);
    const sdkQuery = tableViewQueryToSdkQuery({ page: 1, limit: 1, filter, filterOr: [], sort: [] }, search(q));
    delete sdkQuery.page;
    delete sdkQuery.limit;
    return useListQuery<{ data: AdminNotificationCounts }, Error, AdminNotificationCounts>({
        queryKey: [...KEY, "counts", { locale, sdkQuery }],
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminNotificationCounts }>("notifications/counts", { locale, query: sdkQuery, signal }),
        select: (payload) => payload.data,
    });
}

/**
 * Mark read, mark unread or delete many at once — a discrete action, written at once, patched
 * optimistically in the bell and the table, refetched after.
 */
export function useBulkNotifications() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<
        { action: NotificationBulkAction; updated: number },
        Error,
        { action: NotificationBulkAction; ids: number[] },
        { previous: Snapshots }
    >({
        mutationFn: async (body) =>
            (
                await apiMutate<{ data: { action: NotificationBulkAction; updated: number } }>("POST", "notifications/bulk", {
                    shop,
                    locale,
                    body,
                })
            ).data,
        onMutate: async ({ action, ids }) => {
            await queryClient.cancelQueries({ queryKey: KEY });
            const selected = new Set(ids);
            const now = new Date().toISOString();
            const apply = (rows: AdminNotification[]): AdminNotification[] => {
                if (action === "delete") return rows.filter((n) => !selected.has(n.id));
                return rows.map((n) => {
                    if (!selected.has(n.id)) return n;
                    if (action === "read") return n.read_at === null ? { ...n, read_at: now } : n;
                    return { ...n, read_at: null };
                });
            };
            const previous = patchNotificationCaches(queryClient, (page) => ({ data: apply(page.data), meta: page.meta }), apply);
            return { previous };
        },
        onError: (_error, _input, context) => restoreNotificationCaches(queryClient, context?.previous),
        onSettled: () => void queryClient.invalidateQueries({ queryKey: KEY }),
    });
}

/**
 * Subscribes to the admin's bell channel over the shared Transmit connection. Every push is a nudge
 * ("created" / "read") — the list is refetched from the API, which stays the source of truth. Calls
 * `onCreated` so the caller can, e.g., pulse the bell.
 */
export function useNotificationStream(channel: string | undefined, onCreated?: () => void) {
    const queryClient = useQueryClient();
    useEffect(() => {
        if (channel === undefined) return;
        const subscription = getTransmit().subscription(channel);
        let alive = true;
        const off = subscription.onMessage<{ type: "created" | "read" }>((event) => {
            if (!alive) return;
            void queryClient.invalidateQueries({ queryKey: KEY });
            if (event.type === "created") onCreated?.();
        });
        void subscription.create().catch(() => {
            /** Falls back to the list query's polling interval. */
        });
        return () => {
            alive = false;
            off();
            void subscription.delete();
        };
    }, [channel, queryClient, onCreated]);
}
