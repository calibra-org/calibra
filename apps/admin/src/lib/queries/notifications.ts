"use client";

import type { AdminSchemas } from "@calibra/sdk";
import type { Locale } from "@calibra/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useEffect } from "react";

import { getTransmit } from "#/lib/transmit";

import { apiGet, apiMutate } from "./api-client";

export type AdminNotification = AdminSchemas["schemas"]["AdminNotification"];
type NotificationsMeta = AdminSchemas["schemas"]["AdminNotificationsMeta"];

interface NotificationsEnvelope {
    data: AdminNotification[];
    meta: NotificationsMeta;
}

const KEY = ["admin", "notifications"] as const;
const PAGE_SIZE = 20;

/**
 * The bell's newest notifications plus the badge count (`meta.unread`) and the live channel
 * (`meta.channel`). Polls every two minutes as a fallback for when the SSE stream is down.
 */
export function useNotifications() {
    const locale = useLocale() as Locale;
    return useQuery<NotificationsEnvelope>({
        queryKey: [...KEY, "list", { locale }],
        queryFn: () => apiGet<NotificationsEnvelope>("notifications", { locale, query: { limit: PAGE_SIZE } }),
        refetchInterval: 120_000,
        staleTime: 15_000,
    });
}

/** Mark one notification read; optimistic so the dot and badge drop instantly. */
export function useMarkNotificationRead() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<unknown, Error, { id: number }, { previous: [readonly unknown[], NotificationsEnvelope | undefined][] }>({
        mutationFn: ({ id }) => apiMutate("POST", `notifications/${id}/read`, { locale }),
        onMutate: async ({ id }) => {
            await queryClient.cancelQueries({ queryKey: KEY });
            const previous = queryClient.getQueriesData<NotificationsEnvelope>({ queryKey: KEY });
            queryClient.setQueriesData<NotificationsEnvelope>({ queryKey: KEY }, (current) => {
                if (current === undefined) return current;
                const target = current.data.find((n) => n.id === id);
                if (target === undefined || target.read_at !== null) return current;
                return {
                    data: current.data.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)),
                    meta: { ...current.meta, unread: Math.max(0, current.meta.unread - 1) },
                };
            });
            return { previous };
        },
        onError: (_error, _input, context) => {
            for (const [key, value] of context?.previous ?? []) queryClient.setQueryData(key, value);
        },
        onSettled: () => void queryClient.invalidateQueries({ queryKey: KEY }),
    });
}

/** Mark everything read. */
export function useMarkAllNotificationsRead() {
    const locale = useLocale() as Locale;
    const queryClient = useQueryClient();
    return useMutation<{ data: { updated: number } }, Error, void>({
        mutationFn: () => apiMutate("POST", "notifications/read-all", { locale }),
        onSuccess: () => {
            const now = new Date().toISOString();
            queryClient.setQueriesData<NotificationsEnvelope>({ queryKey: KEY }, (current) =>
                current === undefined
                    ? current
                    : {
                          data: current.data.map((n) => (n.read_at === null ? { ...n, read_at: now } : n)),
                          meta: { ...current.meta, unread: 0 },
                      },
            );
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
