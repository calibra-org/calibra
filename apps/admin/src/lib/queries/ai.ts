"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { useShopSlug } from "#/lib/shop/shop-context";
import type { Paginated } from "#/lib/types";

import { apiGet, apiMutate } from "./api-client";
import { useInfiniteListQuery } from "./infinite-list-query";

type Schemas = AdminSchemas["schemas"];

/**
 * AI apps connected to the shop over MCP (`docs/mcp.md` §4.3, §4.4): connections (an app's OAuth
 * grant, or a personal token), revoking one or all, creating a personal token, and reading the
 * shop's AI policy. Every route refuses console impersonation and AI apps themselves; the API
 * re-checks the role on each call.
 *
 * The shapes are written by hand until the OpenAPI documents for `/admin/ai/*` land (WP-2); then
 * they move to `AdminSchemas["schemas"][…]`.
 */

export type AiAccess = "read" | "read_write";

export type AiConnectionKind = "oauth" | "personal";

export interface AiConnection {
    id: number;
    kind: AiConnectionKind;
    /** The app's name for an OAuth grant, the token's own name for a personal token. */
    name: string;
    client: { name: string; redirect_host: string; verified: boolean } | null;
    access: AiAccess;
    member: { id: number; name: string | null };
    created_at: string;
    last_used_at: string | null;
    /** When the connection switches off if it stays unused (90 days idle). */
    idle_expires_at: string | null;
    /** A personal token's chosen expiry. */
    expires_at: string | null;
    /** A personal token's last four characters. */
    last_four: string | null;
}

export type AiStaffMode = "off" | "read" | "read_write";

export interface AiPolicy {
    enabled: boolean;
    staff_mode: AiStaffMode;
    self_approve: boolean;
    unverified_clients: "off" | "owners_admins" | "all";
    media_import_hosts: string[];
    updated_at: string | null;
}

/** The budget limits of one role (`docs/mcp.md` §7.4). */
export type AiBudgetLimits = Schemas["AiBudgetLimits"];

/** The roles the budgets are set for, most trusted first. */
export const AI_BUDGET_ROLES = ["owner", "admin", "staff"] as const;
export type AiBudgetRole = (typeof AI_BUDGET_ROLES)[number];

/** The whole policy as `GET ai/policy` answers it: effective budgets per role, the code defaults and who saved it last. */
export type AiPolicyDetail = Schemas["AiPolicy"];

/** `PATCH ai/policy`: any field; `budgets` partial per role (`null` resets every override). */
export interface AiPolicyPatch {
    enabled?: boolean;
    staff_mode?: AiStaffMode;
    self_approve?: boolean;
    unverified_clients?: AiPolicy["unverified_clients"];
    media_import_hosts?: string[];
    budgets?: Partial<Record<AiBudgetRole, Partial<AiBudgetLimits>>> | null;
}

/** One request an AI connection made, with what it changed (`docs/mcp.md` §4.5). */
export type AiActivityEntry = Schemas["AiActivityEntry"];

/** A connection created or revoked (the activity page's second tab). */
export type AiConnectionEvent = Schemas["AiConnectionEvent"];

/** A plan (tier-2 preview or tier-3 approval, `docs/mcp.md` §4.6). */
export type McpPlan = Schemas["McpPlan"];
export type McpPlanStatus = McpPlan["status"];
export type McpPlanRendered = Schemas["McpPlanRendered"];

/** A plan on the approvals list, with its requester and connection. */
export type AiApprovalSummary = Schemas["AiApprovalSummary"];

/** One plan on its approval page: `rendered` rebuilt by the API, the approver rule's answer and the AI's note. */
export type AiApproval = Schemas["AiApproval"];

/** Whose connections a list shows: the caller's own, or everyone's (`ai.manage`). */
export type AiConnectionScope = "mine" | "all";

/** Personal token lifetimes the API accepts; `null` lives until revoked. */
export const PERSONAL_TOKEN_LIFETIMES = [7, 30, 90, 365, null] as const;
export type PersonalTokenLifetime = (typeof PERSONAL_TOKEN_LIFETIMES)[number];

/** A shop holds at most this many live personal tokens per member (409 `E_AI_TOKEN_LIMIT`). */
export const PERSONAL_TOKEN_LIMIT = 10;

const CONNECTIONS = ["admin", "ai", "connections"] as const;
const POLICY = ["admin", "ai", "policy"] as const;
const ACTIVITY = ["admin", "ai", "activity"] as const;
const APPROVALS = ["admin", "ai", "approvals"] as const;

/** One page size for both tabs: a member rarely has more than a handful of connections. */
export const AI_CONNECTIONS_PAGE_SIZE = 25;

const connectionId = (row: AiConnection) => row.id;

/**
 * `GET ai/connections`: one kind (apps or personal tokens), the caller's own or everyone's, newest
 * first, one page at a time.
 */
export function useAiConnections({ scope, kind }: { scope: AiConnectionScope; kind: AiConnectionKind }) {
    const locale = useLocale() as Locale;
    return useInfiniteListQuery<AiConnection>({
        queryKey: [...CONNECTIONS, { locale, scope, kind }],
        pageSize: AI_CONNECTIONS_PAGE_SIZE,
        fetchPage: ({ page, limit, signal }) =>
            apiGet<Paginated<AiConnection>>("ai/connections", {
                locale,
                signal,
                query: { scope, "filter[]": [`kind:eq:${kind}`], "sort[]": ["created_at:desc"], page, limit },
            }),
        getId: connectionId,
    });
}

/** `GET ai/policy`: whether AI is on for the shop and what staff may do. */
export function useAiPolicy() {
    const locale = useLocale() as Locale;
    return useQuery<{ data: AiPolicyDetail }, Error, AiPolicyDetail>({
        queryKey: [...POLICY, { locale }],
        queryFn: ({ signal }) => apiGet("ai/policy", { locale, signal }),
        select: (payload) => payload.data,
    });
}

/** `DELETE ai/connections/:id`: disconnect one app or revoke one personal token (same state is a no-op). */
export function useRevokeAiConnection() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: AiConnection }, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate("DELETE", `ai/connections/${id}`, { shop, locale }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: CONNECTIONS }),
    });
}

/** `DELETE ai/connections { reauth_token }`: the owner disconnects every app and token of the shop. */
export function useDisconnectAllAi() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: { revoked: number } }, Error, { reauth_token: string }>({
        mutationFn: (body) => apiMutate("DELETE", "ai/connections", { shop, locale, body }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: CONNECTIONS }),
    });
}

export interface CreatePersonalTokenInput {
    name: string;
    access: AiAccess;
    expires_in_days: PersonalTokenLifetime;
    reauth_token: string;
}

/** `POST ai/personal-tokens`: the token comes back once, in this response only. */
export function useCreatePersonalToken() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: { connection: AiConnection; token: string } }, Error, CreatePersonalTokenInput>({
        mutationFn: (body) => apiMutate("POST", "ai/personal-tokens", { shop, locale, body }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: CONNECTIONS }),
    });
}

/**
 * `PATCH ai/policy` (owner, `ai.policy`): the switches settle-then-persist through it, the host list
 * and the budgets save with a button. A same-value PATCH is a no-op on the API. The answer replaces
 * the cached policy, so every reader (the connections page's AI-off notice too) agrees at once.
 */
export function useUpdateAiPolicy() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: AiPolicyDetail }, Error, AiPolicyPatch>({
        mutationFn: (body) => apiMutate("PATCH", "ai/policy", { shop, locale, body }),
        onSuccess: (payload) => queryClient.setQueryData([...POLICY, { locale }], payload),
        onSettled: () => queryClient.invalidateQueries({ queryKey: POLICY }),
    });
}

/** One page of the activity tables: the log runs long, so it pages like the connections. */
export const AI_ACTIVITY_PAGE_SIZE = 50;

export interface AiActivityFilters {
    scope: AiConnectionScope;
    /** Only requests that served customer rows. */
    pii: boolean;
    /** Only failed requests (HTTP status 400 and up). */
    failed: boolean;
}

/** `GET ai/activity`: the requests of the caller's connections (or everyone's), newest first. */
export function useAiActivity({ scope, pii, failed }: AiActivityFilters) {
    const locale = useLocale() as Locale;
    return useInfiniteListQuery<AiActivityEntry>({
        queryKey: [...ACTIVITY, "requests", { locale, scope, pii, failed }],
        pageSize: AI_ACTIVITY_PAGE_SIZE,
        fetchPage: ({ page, limit, signal }) =>
            apiGet<Paginated<AiActivityEntry>>("ai/activity", {
                locale,
                signal,
                query: {
                    scope,
                    ...(pii ? { pii: "true" } : {}),
                    ...(failed ? { "filter[]": ["status:gte:400"] } : {}),
                    "sort[]": ["occurred_at:desc"],
                    page,
                    limit,
                },
            }),
        getId: (row) => row.id,
    });
}

/** `GET ai/activity/connections`: connections made and ended, and why. */
export function useAiConnectionEvents({ scope }: { scope: AiConnectionScope }) {
    const locale = useLocale() as Locale;
    return useInfiniteListQuery<AiConnectionEvent>({
        queryKey: [...ACTIVITY, "connections", { locale, scope }],
        pageSize: AI_ACTIVITY_PAGE_SIZE,
        fetchPage: ({ page, limit, signal }) =>
            apiGet<Paginated<AiConnectionEvent>>("ai/activity/connections", {
                locale,
                signal,
                query: { scope, "sort[]": ["occurred_at:desc"], page, limit },
            }),
        getId: (row) => row.id,
    });
}

/** The approvals list's tabs: waiting for a decision, or every tier-3 plan. */
export type AiApprovalsTab = "waiting" | "all";

export const AI_APPROVALS_PAGE_SIZE = 25;

/** `GET ai/approvals`: own plans; with `ai.manage` everyone's. */
export function useAiApprovals({ tab }: { tab: AiApprovalsTab }) {
    const locale = useLocale() as Locale;
    return useInfiniteListQuery<AiApprovalSummary>({
        queryKey: [...APPROVALS, "list", { locale, tab }],
        pageSize: AI_APPROVALS_PAGE_SIZE,
        fetchPage: ({ page, limit, signal }) =>
            apiGet<Paginated<AiApprovalSummary>>("ai/approvals", {
                locale,
                signal,
                query: {
                    ...(tab === "waiting" ? { status: "awaiting_approval" } : { "filter[]": ["tier:eq:3"] }),
                    "sort[]": ["created_at:desc"],
                    page,
                    limit,
                },
            }),
        getId: (row) => row.id,
    });
}

/** `GET ai/approvals/:id`: the plan with its diff rebuilt from the current database state. */
export function useAiApproval(id: string) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: AiApproval }, Error, AiApproval>({
        queryKey: [...APPROVALS, "detail", id, { locale }],
        queryFn: ({ signal }) => apiGet(`ai/approvals/${encodeURIComponent(id)}`, { locale, signal }),
        select: (payload) => payload.data,
        /** The diff is rebuilt from live data and the plan can expire while the page is open. */
        staleTime: 0,
    });
}

/** Approve (with a re-auth bound to `ai.approve:<id>`) or deny one plan; the answer replaces the cached detail. */
function usePlanDecision<TBody>(action: "approve" | "deny") {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: AiApproval }, Error, { id: string; body?: TBody }>({
        mutationFn: ({ id, body }) =>
            apiMutate("POST", `ai/approvals/${encodeURIComponent(id)}/${action}`, { shop, locale, body: body ?? {} }),
        onSuccess: (payload, { id }) => queryClient.setQueryData([...APPROVALS, "detail", id, { locale }], payload),
        onSettled: () => queryClient.invalidateQueries({ queryKey: APPROVALS }),
    });
}

/** `POST ai/approvals/:id/approve { reauth_token }`. */
export function useApproveAiPlan() {
    return usePlanDecision<{ reauth_token: string }>("approve");
}

/** `POST ai/approvals/:id/deny`. */
export function useDenyAiPlan() {
    return usePlanDecision<never>("deny");
}
