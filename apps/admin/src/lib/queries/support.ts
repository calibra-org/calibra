"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useEffect } from "react";

import { adminProxyUrl, apiGet, apiMutate, apiUpload } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShop, useShopSlug } from "#/lib/shop/shop-context";
import type { SupportRef } from "#/lib/support/entry";
import { getTransmit } from "#/lib/transmit";

/**
 * Raayti Support, the shop side (`docs/support.md` §2, §5): hooks over `/admin/support/*`. Reads go
 * through the same-origin proxy; every write names the shop it was made in. Keys all start with
 * `["admin", "support"]`, so one invalidation refreshes the list, the counts, the nav chip and an
 * open thread together.
 */

type Schemas = AdminSchemas["schemas"];
export type SupportTicketSummary = Schemas["AdminSupportTicketSummary"];
export type SupportTicket = Schemas["AdminSupportTicket"];
export type SupportMessage = Schemas["AdminSupportMessage"];
export type SupportEvent = Schemas["AdminSupportEvent"];
export type SupportAttachment = Schemas["AdminSupportAttachment"];
export type SupportMeta = Schemas["AdminSupportMeta"];
export type SupportTopic = SupportMeta["topics"][number];
export type SupportImpactCard = SupportMeta["impacts"][number];
export type SupportIncident = Schemas["AdminSupportIncident"];
export type SupportSuggest = Schemas["AdminSupportSuggest"];
export type SupportCounts = Schemas["AdminSupportCounts"];
export type SupportNotificationPrefs = Schemas["AdminSupportNotificationPrefs"];
export type SupportShopStatus = SupportTicketSummary["status"];
export type SupportImpact = SupportImpactCard["impact"];
export type SupportFace = "great" | "okay" | "unhappy";

export const SUPPORT_TABS = ["open", "awaiting_you", "solved", "all"] as const;
export type SupportTab = (typeof SUPPORT_TABS)[number];

const ROOT = ["admin", "support"] as const;

interface Paginated<T> {
    data: T[];
    meta: { page: number; limit: number; total: number; lastPage: number };
}

/** The `GET support/tickets/counts` key and fetcher, shared by the list tabs, the nav chip and the top-bar popover. */
export const supportCountsQuery = {
    queryKey: [...ROOT, "counts"] as const,
    queryFn: () => apiGet<{ data: SupportCounts }>("support/tickets/counts", { locale: "fa" }),
};

export function useSupportCounts(options: { staleTime?: number; enabled?: boolean } = {}) {
    return useQuery<{ data: SupportCounts }, Error, SupportCounts>({
        ...supportCountsQuery,
        select: (payload) => payload.data,
        staleTime: options.staleTime ?? 30_000,
        enabled: options.enabled,
        refetchOnWindowFocus: true,
    });
}

/** Topics, impact cards with this plan's targets, hours, incidents and limits (the start flow and the popover). */
export function useSupportMeta(options: { enabled?: boolean } = {}) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: SupportMeta }, Error, SupportMeta>({
        queryKey: [...ROOT, "meta", { locale }],
        queryFn: () => apiGet<{ data: SupportMeta }>("support/meta", { locale }),
        select: (payload) => payload.data,
        staleTime: 60_000,
        enabled: options.enabled,
    });
}

export interface SuggestParams {
    q: string;
    category: string | null;
    ref: SupportRef | null;
    route: string | null;
}

/** Live help while describing (inferred topic, snippets, incidents, duplicates). Debounce `q` in the caller. */
export function useSupportSuggest(params: SuggestParams, enabled: boolean) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: SupportSuggest }, Error, SupportSuggest>({
        queryKey: [...ROOT, "suggest", params, { locale }],
        queryFn: ({ signal }) =>
            apiGet<{ data: SupportSuggest }>("support/suggest", {
                locale,
                signal,
                query: {
                    q: params.q.length > 0 ? params.q.slice(0, 500) : undefined,
                    category: params.category ?? undefined,
                    ref: params.ref ? `${params.ref.kind}:${params.ref.id}` : undefined,
                    route: params.route ?? undefined,
                },
            }),
        select: (payload) => payload.data,
        enabled,
        staleTime: 30_000,
        placeholderData: (previous) => previous,
    });
}

export interface SupportListParams {
    tab: SupportTab;
    page: number;
    limit: number;
    q: string;
    category: string | null;
    requester: number | null;
    linked: string | null;
}

/** One tab of the shop's tickets, keep-previous so a tab or filter switch never flashes empty. */
export function useSupportTickets(params: SupportListParams) {
    const locale = useLocale() as Locale;
    const filter: string[] = [];
    if (params.category) filter.push(`category_key:eq:${params.category}`);
    if (params.requester !== null) filter.push(`requester_user_id:eq:${params.requester}`);
    return useListQuery<Paginated<SupportTicketSummary>>({
        queryKey: [...ROOT, "list", params, { locale }],
        queryFn: () =>
            apiGet<Paginated<SupportTicketSummary>>("support/tickets", {
                locale,
                query: {
                    tab: params.tab,
                    page: params.page,
                    limit: params.limit,
                    q: params.q.trim().length > 0 ? params.q.trim() : undefined,
                    linked: params.linked ?? undefined,
                    "filter[]": filter.length > 0 ? filter : undefined,
                },
            }),
    });
}

/** The newest few tickets, for the top-bar popover. */
export function useRecentSupportTickets(enabled: boolean) {
    const locale = useLocale() as Locale;
    return useQuery<Paginated<SupportTicketSummary>, Error, SupportTicketSummary[]>({
        queryKey: [...ROOT, "recent", { locale }],
        queryFn: () => apiGet<Paginated<SupportTicketSummary>>("support/tickets", { locale, query: { tab: "open", limit: 4 } }),
        select: (payload) => payload.data,
        enabled,
        staleTime: 30_000,
    });
}

function ticketKey(id: number, locale: Locale) {
    return [...ROOT, "ticket", id, { locale }] as const;
}

/** One thread. Polls slowly as a fallback; the Transmit nudge ({@link useSupportTicketStream}) is the fast path. */
export function useSupportTicket(id: number) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: SupportTicket }, Error, SupportTicket>({
        queryKey: ticketKey(id, locale),
        queryFn: () => apiGet<{ data: SupportTicket }>(`support/tickets/${id}`, { locale }),
        select: (payload) => payload.data,
        enabled: id > 0,
        refetchInterval: 60_000,
    });
}

/**
 * Live updates of one thread (`support-tickets/:tenantId/:ticketId`): every nudge refetches the
 * thread (a reply, a status change, the agent typing). The list and counts refresh on `changed`.
 */
export function useSupportTicketStream(id: number) {
    const queryClient = useQueryClient();
    const { shop, memberships } = useShop();
    const tenantId = memberships.find((membership) => membership.shop.slug === shop)?.shop.id;
    useEffect(() => {
        if (tenantId === undefined || id <= 0) return;
        const subscription = getTransmit().subscription(`support-tickets/${tenantId}/${id}`);
        let alive = true;
        const off = subscription.onMessage<{ type: "changed" | "typing" | "read" }>((event) => {
            if (!alive) return;
            void queryClient.invalidateQueries({ queryKey: [...ROOT, "ticket", id] });
            if (event.type === "changed") {
                void queryClient.invalidateQueries({ queryKey: [...ROOT, "list"] });
                void queryClient.invalidateQueries({ queryKey: [...ROOT, "counts"] });
            }
        });
        void subscription.create().catch(() => {
            /** Falls back to the thread's slow polling. */
        });
        return () => {
            alive = false;
            off();
            void subscription.delete();
        };
    }, [id, tenantId, queryClient]);
}

/** A thread as the server sent it after a write: cache it, then refresh the list, counts and recent rows. */
function useAfterTicketWrite() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    return (ticket: SupportTicket | undefined) => {
        if (ticket) queryClient.setQueryData(ticketKey(ticket.id, locale), { data: ticket });
        void queryClient.invalidateQueries({ queryKey: [...ROOT, "list"] });
        void queryClient.invalidateQueries({ queryKey: [...ROOT, "counts"] });
        void queryClient.invalidateQueries({ queryKey: [...ROOT, "recent"] });
    };
}

export interface CreateTicketInput {
    body: string;
    category_key?: string;
    /** The emergency flag; the only impact a member may send (priority is derived on the server). */
    impact?: "shop_down";
    fields?: Record<string, string>;
    linked_refs?: SupportRef[];
    context?: Record<string, unknown>;
    attachment_ids?: number[];
    shared_with_shop?: boolean;
    cc_user_ids?: number[];
    access_grant?: boolean;
}

export function useCreateSupportTicket() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const after = useAfterTicketWrite();
    return useMutation<{ data: SupportTicket }, Error, CreateTicketInput>({
        mutationFn: (body) => apiMutate("POST", "support/tickets", { shop, locale, body }),
        onSuccess: (payload) => after(payload.data),
    });
}

/** «لغو ارسال» inside the undo window: the ticket is deleted and the operators are never told. */
export function useCancelSupportTicket() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<void, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate("DELETE", `support/tickets/${id}/pending`, { shop, locale }),
        onSuccess: (_, { id }) => {
            queryClient.removeQueries({ queryKey: [...ROOT, "ticket", id] });
            void queryClient.invalidateQueries({ queryKey: ROOT });
        },
    });
}

export function useReplySupportTicket(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const after = useAfterTicketWrite();
    return useMutation<{ data: SupportTicket }, Error, { body: string; attachment_ids?: number[] }>({
        mutationFn: (body) => apiMutate("POST", `support/tickets/${id}/messages`, { shop, locale, body }),
        onSuccess: (payload) => after(payload.data),
    });
}

/** The start flow's duplicate guard: «افزودن به آن» posts the description as a reply on that ticket. */
export function useAddToSupportTicket() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const after = useAfterTicketWrite();
    return useMutation<{ data: SupportTicket }, Error, { id: number; body: string; attachment_ids?: number[] }>({
        mutationFn: ({ id, ...body }) => apiMutate("POST", `support/tickets/${id}/messages`, { shop, locale, body }),
        onSuccess: (payload) => after(payload.data),
    });
}

/** «پیگیری جدید» on a closed ticket: a new linked ticket; resolves to it. */
export function useFollowupSupportTicket(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const after = useAfterTicketWrite();
    return useMutation<{ data: SupportTicket }, Error, { body: string; attachment_ids?: number[] }>({
        mutationFn: (body) => apiMutate("POST", `support/tickets/${id}/followup`, { shop, locale, body }),
        onSuccess: (payload) => after(payload.data),
    });
}

export type SupportTicketAction = "solve" | "escalate";

export function useSupportTicketAction(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const after = useAfterTicketWrite();
    return useMutation<{ data: SupportTicket }, Error, { action: SupportTicketAction; reason?: string }>({
        mutationFn: ({ action, reason }) =>
            apiMutate("POST", `support/tickets/${id}/${action}`, { shop, locale, body: reason ? { reason } : undefined }),
        onSuccess: (payload) => after(payload.data),
    });
}

export interface CsatResult {
    data: SupportTicket;
    meta: { changed: boolean; offer_reopen: boolean };
}

export function useRateSupportTicket(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const after = useAfterTicketWrite();
    return useMutation<CsatResult, Error, { score: SupportFace; comment?: string | null }>({
        mutationFn: (body) => apiMutate("PUT", `support/tickets/${id}/csat`, { shop, locale, body }),
        onSuccess: (payload) => after(payload.data),
    });
}

export interface TicketPatch {
    shared_with_shop?: boolean;
    cc_user_ids?: number[];
    access_grant?: boolean;
    muted?: boolean;
}

/** Sharing, CC, temporary access and the caller's mute. The switches settle first (`useSettleMutation`); a same value writes nothing. */
export function useUpdateSupportTicket(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const after = useAfterTicketWrite();
    return useMutation<{ data: SupportTicket; meta: { changed: boolean } }, Error, TicketPatch>({
        mutationFn: (body) => apiMutate("PATCH", `support/tickets/${id}`, { shop, locale, body }),
        onSuccess: (payload) => after(payload.data),
    });
}

/** The caller's per-channel Support notification switches in this shop. */
export function useSupportPrefs() {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "prefs"],
        queryFn: () => apiGet<{ data: SupportNotificationPrefs }>("support/preferences", { locale }),
        select: (payload) => payload.data,
        staleTime: 60_000,
    });
}

/** Writes some switches (settled first by the caller; a same value writes nothing on the API). */
export function useUpdateSupportPrefs() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: SupportNotificationPrefs; meta: { changed: boolean } }, Error, Partial<SupportNotificationPrefs>>({
        mutationFn: (body) => apiMutate("PATCH", "support/preferences", { shop, locale, body }),
        onSuccess: (payload) => queryClient.setQueryData([...ROOT, "prefs"], { data: payload.data }),
    });
}

/** Marks the thread read up to its newest message (drives receipts and the unread dot). */
export function useMarkSupportTicketRead(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<unknown, Error, void>({
        mutationFn: () => apiMutate("POST", `support/tickets/${id}/read`, { shop, locale }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: [...ROOT, "list"] });
            void queryClient.invalidateQueries({ queryKey: [...ROOT, "counts"] });
            void queryClient.invalidateQueries({ queryKey: [...ROOT, "recent"] });
        },
    });
}

/** A typing heartbeat, so the console shows «در حال نوشتن…». Fire-and-forget. */
export function useSupportTypingBeat(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return () => {
        void apiMutate("POST", `support/tickets/${id}/typing`, { shop, locale }).catch(() => {
            /** A lost heartbeat only hides the typing hint for a moment. */
        });
    };
}

/** «مشکلم حل شد» on a snippet or an incident notice. */
export function useSupportDeflect() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, { snippet_id?: number; incident_id?: number; category_key?: string; query?: string }>({
        mutationFn: (body) => apiMutate("POST", "support/deflections", { shop, locale, body }),
    });
}

/** «پیگیری این اختلال»: follow an incident's updates without opening a ticket. */
export function useSubscribeIncident() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<unknown, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate("POST", `support/incidents/${id}/subscribe`, { shop, locale }),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: [...ROOT, "meta"] }),
    });
}

/** Undo «خبرم کنید»: stop following an incident. */
export function useUnsubscribeIncident() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<unknown, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate("DELETE", `support/incidents/${id}/subscribe`, { shop, locale }),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: [...ROOT, "meta"] }),
    });
}

/** One pending upload with progress; the ticket or reply claims it by id. */
export function useUploadSupportAttachment() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return (file: File, onProgress: (percent: number) => void) => {
        const body = new FormData();
        body.append("file", file);
        return apiUpload<{ data: SupportAttachment }>("support/attachments", body, { shop, locale, onProgress });
    };
}

/** The proxy URL that streams an attachment (images render from it; other files download). */
export function supportAttachmentUrl(attachment: Pick<SupportAttachment, "id">, shop?: string): string {
    return adminProxyUrl(`support/attachments/${attachment.id}`, undefined, shop);
}
