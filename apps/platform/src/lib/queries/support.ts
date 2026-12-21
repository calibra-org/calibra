"use client";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { platformGet, platformSend, platformUpload } from "#/lib/api-client";
import type {
    PaginationMeta,
    SupportAttachment,
    SupportBulkResult,
    SupportCalendar,
    SupportCategory,
    SupportCounts,
    SupportFeatureRequest,
    SupportHoliday,
    SupportIncident,
    SupportMacro,
    SupportMacroPreview,
    SupportOperator,
    SupportPresence,
    SupportReport,
    SupportSavedView,
    SupportSlaPolicy,
    SupportSnippet,
    SupportStatus,
    SupportTeam,
    SupportTicket,
    SupportTicketContext,
    SupportTicketRow,
    SupportViewKey,
} from "#/lib/types";

import { useListQuery } from "./list-query";

type Envelope<T> = { data: T };

/** The inbox's system views, in the order the tab strip shows them (`docs/support.md` §3). */
export const SUPPORT_VIEWS = [
    "mine",
    "unassigned",
    "open",
    "sla",
    "urgent",
    "waiting",
    "on_hold",
    "snoozed",
    "mentions",
    "solved",
    "all",
] as const satisfies readonly SupportViewKey[];

/** Statuses an operator may set (the API refuses `new` and `closed`). */
export const SUPPORT_SETTABLE_STATUSES = [
    "open",
    "on_hold",
    "awaiting_customer",
    "solved",
] as const satisfies readonly SupportStatus[];
export const SUPPORT_PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export const INCIDENT_STATUSES = ["investigating", "identified", "monitoring", "resolved"] as const;
export const FEATURE_STATUSES = ["open", "planned", "in_progress", "shipped", "declined"] as const;

/** Inbox toolbar state, serialized to `GET /support/tickets`. A saved view sends `view_id` instead of `view`. */
export interface SupportTicketsQuery {
    view?: SupportViewKey;
    viewId?: number;
    q?: string;
    priority?: string;
    /** Only tickets the shop flagged as an emergency («اضطراری از طرف فروشگاه»). */
    emergency?: boolean;
    category?: string;
    team?: string;
    shop?: number;
    page: number;
    limit?: number;
}

/** `GET /support/tickets` query string. The server sorts by the nearest SLA due date, then priority. */
export function supportTicketsQueryString(query: SupportTicketsQuery): string {
    const params = new URLSearchParams();
    params.set("page", String(query.page));
    params.set("limit", String(query.limit ?? 25));
    if (query.viewId !== undefined) params.set("view_id", String(query.viewId));
    else if (query.view !== undefined && query.view !== "all") params.set("view", query.view);
    if (query.q) params.set("q", query.q);
    if (query.priority) params.set("priority", query.priority);
    if (query.emergency) params.set("emergency", "true");
    if (query.category) params.set("category", query.category);
    if (query.team) params.set("team", query.team);
    if (query.shop !== undefined) params.set("shop", String(query.shop));
    return params.toString();
}

export type SupportTicketsPage = { data: SupportTicketRow[]; meta: PaginationMeta };

/** The active inbox view, refreshed every 15 s (the console has no push channel, §3 "Polling"). */
export function useSupportTickets(query: SupportTicketsQuery, options: { scope?: unknown; poll?: boolean } = {}) {
    return useListQuery({
        queryKey: ["support", "tickets", query],
        queryFn: () => platformGet<SupportTicketsPage>(`support/tickets?${supportTicketsQueryString(query)}`),
        refetchInterval: options.poll === false ? false : 15_000,
        scope: options.scope,
    });
}

/** Every system view's count and the operator's unread badge, refreshed every minute. */
export function useSupportCounts() {
    return useQuery({
        queryKey: ["support", "counts"],
        queryFn: () => platformGet<Envelope<SupportCounts>>("support/tickets/counts").then((r) => r.data),
        refetchInterval: 60_000,
    });
}

/** The ticket page, polled every 5 s while open so presence, replies and field edits arrive (§3). */
export function useSupportTicket(id: number) {
    return useQuery({
        queryKey: ["support", "ticket", id],
        queryFn: () => platformGet<Envelope<SupportTicket>>(`support/tickets/${id}`).then((r) => r.data),
        refetchInterval: 5_000,
    });
}

/** The shop sidebar: heavier, loaded once per ticket and refreshed on focus only. */
export function useSupportTicketContext(id: number) {
    return useQuery({
        queryKey: ["support", "context", id],
        queryFn: () => platformGet<Envelope<SupportTicketContext>>(`support/tickets/${id}/context`).then((r) => r.data),
        staleTime: 60_000,
    });
}

function invalidateInbox(qc: QueryClient) {
    void qc.invalidateQueries({ queryKey: ["support", "tickets"] });
    void qc.invalidateQueries({ queryKey: ["support", "counts"] });
}

/** Puts a fresh ticket payload in the cache and refreshes the inbox around it. */
function useApplyTicket() {
    const qc = useQueryClient();
    return (ticket: SupportTicket) => {
        qc.setQueryData(["support", "ticket", ticket.id], ticket);
        invalidateInbox(qc);
    };
}

export interface SupportTicketPatch {
    version?: number;
    status?: string;
    priority?: string;
    category_key?: string;
    team_key?: string | null;
    assignee_id?: number | null;
    tags?: string[];
    snoozed_until?: string | null;
    spam?: boolean;
    incident_id?: number | null;
    feature_request_id?: number | null;
}

/**
 * `PATCH /support/tickets/:id` with the ticket's `version`. A same-value write is a server no-op
 * (`changed: false`). A 409 `E_TICKET_VERSION` means someone else changed the ticket: the hook
 * refetches it so the field shows the current value, and the caller's settle hook falls back.
 */
export function useUpdateSupportTicket(id: number) {
    const qc = useQueryClient();
    const apply = useApplyTicket();
    return useMutation({
        mutationFn: (patch: SupportTicketPatch) =>
            platformSend<{ data: SupportTicket; changed: boolean }>("PATCH", `support/tickets/${id}`, patch),
        onSuccess: (result) => apply(result.data),
        onError: () => void qc.invalidateQueries({ queryKey: ["support", "ticket", id] }),
    });
}

export interface SupportReplyInput {
    body: string;
    visibility: "public" | "internal";
    last_seen_message_id?: number | null;
    then_status?: string | null;
    mentions?: number[];
    attachment_ids?: number[];
    macro_id?: number | null;
}

/** A public reply or an internal note. Errors are handled inline (the 409 stale guard keeps the draft). */
export function useReplySupportTicket(id: number) {
    const apply = useApplyTicket();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: (input: SupportReplyInput) =>
            platformSend<{ data: SupportTicket; message_id: number }>("POST", `support/tickets/${id}/messages`, input),
        onSuccess: (result) => apply(result.data),
    });
}

/**
 * The viewing / typing heartbeat; answers who else is on the ticket. Quiet on failure. `visibility`
 * says which draft is being typed: only a public one shows the shop «در حال نوشتن».
 */
export function useSupportPresence(id: number) {
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: (beat: { state: "viewing" | "typing"; visibility: "public" | "internal" }) =>
            platformSend<Envelope<SupportPresence[]>>("POST", `support/tickets/${id}/presence`, beat).then((r) => r.data),
    });
}

/** Merges ticket `id` into `target_id` (same shop); answers the target. */
export function useMergeSupportTicket(id: number) {
    const apply = useApplyTicket();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: (targetId: number) =>
            platformSend<Envelope<SupportTicket>>("POST", `support/tickets/${id}/merge`, { target_id: targetId }).then(
                (r) => r.data,
            ),
        onSuccess: apply,
    });
}

/** A macro's text rendered for this ticket (variables filled), plus its actions. */
export function useMacroPreview(id: number) {
    return useMutation({
        mutationFn: (macroId: number) =>
            platformSend<Envelope<SupportMacroPreview>>("POST", `support/tickets/${id}/macro-preview`, {
                macro_id: macroId,
            }).then((r) => r.data),
    });
}

export type SupportBulkInput =
    | { action: "assign"; assignee_id: number | null }
    | { action: "status"; status: string }
    | { action: "priority"; priority: string }
    | { action: "team"; team_key: string }
    | { action: "tags"; add_tags?: string[]; remove_tags?: string[] }
    | { action: "incident"; incident_id: number | null }
    | { action: "macro"; macro_id: number };

/** One action over up to 100 selected tickets; answers which changed, which were already so, which failed. */
export function useBulkSupportTickets() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: SupportBulkInput & { ids: number[] }) =>
            platformSend<Envelope<SupportBulkResult>>("POST", "support/tickets/bulk", input).then((r) => r.data),
        onSettled: () => {
            invalidateInbox(qc);
            void qc.invalidateQueries({ queryKey: ["support", "ticket"] });
        },
    });
}

/** «بعدی»: assigns the caller the most urgent unassigned ticket of their teams (`null` when the queue is empty). */
export function useTakeNextTicket() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: () => platformSend<Envelope<SupportTicket | null>>("POST", "support/take-next").then((r) => r.data),
        onSuccess: (ticket) => {
            if (ticket) qc.setQueryData(["support", "ticket", ticket.id], ticket);
            invalidateInbox(qc);
        },
    });
}

/** Live operators with their teams and «غایب» flag (assignee pickers, mentions, the away switch). */
export function useSupportOperators() {
    return useQuery({
        queryKey: ["support", "operators"],
        queryFn: () => platformGet<Envelope<SupportOperator[]>>("support/operators").then((r) => r.data),
        staleTime: 60_000,
    });
}

/** «غایب» on / off. Going away returns the operator's open tickets to their team queue. */
export function useSetSupportAway() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (away: boolean) => platformSend<Envelope<unknown>>("POST", "support/availability", { away }),
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: ["support", "operators"] });
            invalidateInbox(qc);
        },
    });
}

/** Clears the mention badge and / or the new-ticket badge. */
export function useMarkSupportSeen() {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: (input: { mentions?: boolean; tickets?: boolean }) =>
            platformSend<Envelope<unknown>>("POST", "support/seen", input),
        onSuccess: () => void qc.invalidateQueries({ queryKey: ["support", "counts"] }),
    });
}

/** A pending upload on a ticket, claimed by the next message that lists its id. */
export function useUploadSupportAttachment(ticketId: number) {
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: (file: File) => {
            const form = new FormData();
            form.set("ticket_id", String(ticketId));
            form.set("file", file);
            return platformUpload<Envelope<SupportAttachment>>("support/attachments", form).then((r) => r.data);
        },
    });
}

/** The proxy path a console attachment downloads from (streamed through the API, never public). */
export function supportAttachmentHref(id: number): string {
    return `/api/platform/support/attachments/${id}`;
}

/** A read-only Support collection (`macros`, `categories`, `teams`, …) under `{ data: T[] }`. */
function useSupportCollection<T>(resource: string, params = "") {
    return useQuery({
        queryKey: ["support", resource, params],
        queryFn: () => platformGet<Envelope<T[]>>(`support/${resource}${params ? `?${params}` : ""}`).then((r) => r.data),
    });
}

/**
 * Create / update / delete for one Support collection. Each write refetches the collection; the
 * caller passes the success toast so this module reads no message namespace.
 */
function useSupportCrud<TInput>(resource: string, messages: { saved?: string; deleted?: string } = {}) {
    const qc = useQueryClient();
    const refresh = () => void qc.invalidateQueries({ queryKey: ["support", resource] });
    const create = useMutation({
        meta: messages.saved ? { successMessage: messages.saved } : undefined,
        mutationFn: (input: TInput) => platformSend<Envelope<unknown>>("POST", `support/${resource}`, input),
        onSuccess: refresh,
    });
    const update = useMutation({
        meta: messages.saved ? { successMessage: messages.saved } : undefined,
        mutationFn: ({ id, input }: { id: number; input: Partial<TInput> }) =>
            platformSend<Envelope<unknown>>("PATCH", `support/${resource}/${id}`, input),
        onSuccess: refresh,
    });
    const remove = useMutation({
        meta: messages.deleted ? { successMessage: messages.deleted } : undefined,
        mutationFn: (id: number) => platformSend<unknown>("DELETE", `support/${resource}/${id}`),
        onSuccess: refresh,
    });
    return { create, update, remove };
}

export interface SupportMacroInput {
    title: string;
    body: string;
    category_key: string | null;
    shared: boolean;
    actions: { status?: string; priority?: string; tags?: string[]; team?: string };
    active: boolean;
}

export function useSupportMacros(includeInactive = false) {
    return useSupportCollection<SupportMacro>("macros", includeInactive ? "include_inactive=true" : "");
}
export function useSupportMacroCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportMacroInput>("macros", messages);
}

export interface SupportViewInput {
    name: string;
    filters: Record<string, unknown>;
    shared: boolean;
}
export function useSupportViews() {
    return useSupportCollection<SupportSavedView>("views");
}
export function useSupportViewCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportViewInput>("views", messages);
}

export interface SupportCategoryInput {
    key: string;
    name: { fa: string; en?: string };
    keywords: string[];
    route_prefixes: string[];
    default_team: string | null;
    default_priority: string;
    active: boolean;
}
export function useSupportCategories() {
    return useSupportCollection<SupportCategory>("categories");
}
export function useSupportCategoryCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportCategoryInput>("categories", messages);
}

/**
 * `POST /support/categories/reorder`, fed by `useSortableOrder` (drag-and-drop, settle-then-persist).
 * The new order lands in the cache at once and rolls back on failure.
 */
export function useReorderSupportCategories() {
    const qc = useQueryClient();
    const key = ["support", "categories", ""];
    return useMutation({
        mutationFn: (ids: number[]) =>
            platformSend<{ data: SupportCategory[]; changed: boolean }>("POST", "support/categories/reorder", { ids }).then(
                (r) => r.data,
            ),
        onMutate: (ids) => {
            const previous = qc.getQueryData<SupportCategory[]>(key);
            if (previous) {
                const byId = new Map(previous.map((row) => [row.id, row]));
                qc.setQueryData(
                    key,
                    ids.map((id) => byId.get(id)).filter((row): row is SupportCategory => row !== undefined),
                );
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(key, context.previous);
        },
        onSuccess: (rows) => qc.setQueryData(key, rows),
    });
}

export interface SupportTeamInput {
    key: string;
    name: { fa: string; en?: string };
    active: boolean;
    members: { platform_user_id: number; is_lead?: boolean }[];
}
export function useSupportTeams() {
    return useSupportCollection<SupportTeam>("teams");
}
export function useSupportTeamCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportTeamInput>("teams", messages);
}

export interface SupportSlaPolicyInput {
    plan_tier: string;
    priority: string;
    first_response_min: number;
    next_response_min: number;
    resolution_min: number;
    clock: "business" | "calendar";
}
export function useSupportSlaPolicies() {
    return useSupportCollection<SupportSlaPolicy>("sla-policies");
}
export function useSupportSlaPolicyCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportSlaPolicyInput>("sla-policies", messages);
}

export function useSupportCalendar() {
    return useQuery({
        queryKey: ["support", "calendar"],
        queryFn: () => platformGet<Envelope<SupportCalendar>>("support/calendar").then((r) => r.data),
    });
}

/** `PUT /support/calendar`: the weekly hours and the half-day end. */
export function useUpdateSupportCalendar(savedMessage: string) {
    const qc = useQueryClient();
    return useMutation({
        meta: { successMessage: savedMessage },
        mutationFn: (input: Pick<SupportCalendar, "weekly" | "half_day_end">) =>
            platformSend<Envelope<SupportCalendar>>("PUT", "support/calendar", input),
        onSuccess: () => void qc.invalidateQueries({ queryKey: ["support", "calendar"] }),
    });
}

export interface SupportHolidayInput {
    date: string;
    title: string;
    kind: "fixed" | "lunar" | "custom";
    half_day: boolean;
}
export function useSupportHolidays() {
    return useSupportCollection<SupportHoliday>("holidays");
}
export function useSupportHolidayCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportHolidayInput>("holidays", messages);
}

export interface SupportSnippetInput {
    category_key: string | null;
    title: string;
    body: string;
    keywords: string[];
    active: boolean;
}
export function useSupportSnippets() {
    return useSupportCollection<SupportSnippet>("snippets");
}
export function useSupportSnippetCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportSnippetInput>("snippets", messages);
}

export interface SupportIncidentInput {
    title: string;
    body: string;
    status: string;
    affected_categories: string[];
}
export function useSupportIncidents() {
    return useSupportCollection<SupportIncident>("incidents");
}
export function useSupportIncidentCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportIncidentInput>("incidents", messages);
}

/**
 * `POST /support/incidents/:id/updates`: one templated public message on every linked ticket, one
 * SMS per shop; `resolved` also solves the linked tickets.
 */
export function usePostIncidentUpdate(savedMessage: string) {
    const qc = useQueryClient();
    return useMutation({
        meta: { successMessage: savedMessage },
        mutationFn: ({ id, status, body }: { id: number; status: string; body: string }) =>
            platformSend<unknown>("POST", `support/incidents/${id}/updates`, { status, body }),
        onSuccess: () => {
            void qc.invalidateQueries({ queryKey: ["support", "incidents"] });
            invalidateInbox(qc);
        },
    });
}

export interface SupportFeatureInput {
    title: string;
    body: string;
    status: string;
    category_key: string | null;
}
export function useSupportFeatures() {
    return useSupportCollection<SupportFeatureRequest>("feature-requests");
}
export function useSupportFeatureCrud(messages?: { saved?: string; deleted?: string }) {
    return useSupportCrud<SupportFeatureInput>("feature-requests", messages);
}

/** `GET /support/reports?from&to` (calendar dates, at most a year). */
export function useSupportReport(range: { from: string; to: string }) {
    return useListQuery({
        queryKey: ["support", "reports", range],
        queryFn: () =>
            platformGet<Envelope<SupportReport>>(`support/reports?from=${range.from}&to=${range.to}`).then((r) => r.data),
    });
}
