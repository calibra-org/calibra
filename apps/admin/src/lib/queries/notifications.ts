"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type InfiniteData, type QueryClient, type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useEffect } from "react";

import { useShopSlug } from "#/lib/shop/shop-context";
import { getTransmit } from "#/lib/transmit";

import { apiGet, apiMutate } from "./api-client";
import { useInfiniteListQuery } from "./infinite-list-query";

export type AdminNotification = AdminSchemas["schemas"]["AdminNotification"];
type NotificationsMeta = AdminSchemas["schemas"]["AdminNotificationsMeta"];

/** One page of the bell list; `meta` also carries the badge count and the live channel. */
export interface NotificationsPage {
    data: AdminNotification[];
    meta: NotificationsMeta;
}

type NotificationsCache = InfiniteData<NotificationsPage, number>;

const KEY = ["admin", "notifications"] as const;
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
        queryKey: [...KEY, "list", { locale }],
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

/** Apply `update` to every cached bell page; returns the snapshots for rollback. */
function patchNotificationCaches(
    queryClient: QueryClient,
    update: (page: NotificationsPage) => NotificationsPage,
): Array<[QueryKey, NotificationsCache | undefined]> {
    const snapshots = queryClient.getQueriesData<NotificationsCache>({ queryKey: KEY });
    for (const [key, snapshot] of snapshots) {
        if (snapshot === undefined) continue;
        queryClient.setQueryData<NotificationsCache>(key, { ...snapshot, pages: snapshot.pages.map(update) });
    }
    return snapshots;
}

/** Mark one notification read; optimistic so the dot and badge drop instantly. */
export function useMarkNotificationRead() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<unknown, Error, { id: number }, { previous: Array<[QueryKey, NotificationsCache | undefined]> }>({
        mutationFn: ({ id }) => apiMutate("POST", `notifications/${id}/read`, { shop, locale }),
        onMutate: async ({ id }) => {
            await queryClient.cancelQueries({ queryKey: KEY });
            const now = new Date().toISOString();
            const snapshots = queryClient.getQueriesData<NotificationsCache>({ queryKey: KEY });
            const wasUnread = snapshots.some(([, cache]) =>
                cache?.pages.some((page) => page.data.some((n) => n.id === id && n.read_at === null)),
            );
            if (!wasUnread) return { previous: [] };
            const previous = patchNotificationCaches(queryClient, (page) => ({
                data: page.data.map((n) => (n.id === id ? { ...n, read_at: now } : n)),
                meta: { ...page.meta, unread: Math.max(0, page.meta.unread - 1) },
            }));
            return { previous };
        },
        onError: (_error, _input, context) => {
            for (const [key, value] of context?.previous ?? []) queryClient.setQueryData(key, value);
        },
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
