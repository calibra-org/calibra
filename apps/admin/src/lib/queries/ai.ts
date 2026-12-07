"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { useShopSlug } from "#/lib/shop/shop-context";
import type { Paginated } from "#/lib/types";

import { apiGet, apiMutate } from "./api-client";
import { useInfiniteListQuery } from "./infinite-list-query";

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

/** Whose connections a list shows: the caller's own, or everyone's (`ai.manage`). */
export type AiConnectionScope = "mine" | "all";

/** Personal token lifetimes the API accepts; `null` lives until revoked. */
export const PERSONAL_TOKEN_LIFETIMES = [7, 30, 90, 365, null] as const;
export type PersonalTokenLifetime = (typeof PERSONAL_TOKEN_LIFETIMES)[number];

/** A shop holds at most this many live personal tokens per member (409 `E_AI_TOKEN_LIMIT`). */
export const PERSONAL_TOKEN_LIMIT = 10;

const CONNECTIONS = ["admin", "ai", "connections"] as const;
const POLICY = ["admin", "ai", "policy"] as const;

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
    return useQuery<{ data: AiPolicy }, Error, AiPolicy>({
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
