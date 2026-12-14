"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import type { MemberRole } from "#/lib/shop/capabilities";
import { useShopSlug } from "#/lib/shop/shop-context";

import { apiGet, apiMutate } from "./api-client";

/**
 * The shop's team (`/api/v1/admin/team/*`, `docs/multi-workspace.md` §4.2): members, pending
 * invitations, role changes, removal, leaving, ownership transfer and closing the shop. Every
 * mutation names the shop captured when its hook rendered, and the API re-checks the role matrix,
 * the last-owner rule and re-auth on each call.
 */
export type TeamMember = AdminSchemas["schemas"]["TeamMember"];
export type TeamInvitation = AdminSchemas["schemas"]["TeamInvitation"];

const MEMBERS = ["admin", "team", "members"] as const;
const INVITATIONS = ["admin", "team", "invitations"] as const;

/** `enabled: false` for a member without `team.manage` (the list is admin-only, and a 403 would reload the page). */
export function useTeamMembers(enabled = true) {
    const locale = useLocale() as Locale;
    return useQuery<{ data: TeamMember[] }, Error, TeamMember[]>({
        queryKey: [...MEMBERS, { locale }],
        queryFn: () => apiGet("team/members", { locale }),
        select: (payload) => payload.data,
        enabled,
    });
}

export function useTeamInvitations() {
    const locale = useLocale() as Locale;
    return useQuery<{ data: TeamInvitation[] }, Error, TeamInvitation[]>({
        queryKey: [...INVITATIONS, { locale }],
        queryFn: () => apiGet("team/invitations", { locale }),
        select: (payload) => payload.data,
    });
}

/** `PATCH team/members/:id { role }` (a same-role write is a no-op on the API). */
export function useChangeMemberRole() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: { member: TeamMember; changed: boolean } }, Error, { id: number; role: MemberRole }>({
        mutationFn: ({ id, role }) => apiMutate("PATCH", `team/members/${id}`, { shop, locale, body: { role } }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: MEMBERS }),
    });
}

export function useRemoveMember() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<void, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate("DELETE", `team/members/${id}`, { shop, locale }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: MEMBERS }),
    });
}

export function useInviteMember() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<{ data: TeamInvitation }, Error, { email: string; role: MemberRole }>({
        mutationFn: (body) => apiMutate("POST", "team/invitations", { shop, locale, body }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: INVITATIONS }),
    });
}

export function useResendInvitation() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<unknown, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate("POST", `team/invitations/${id}/resend`, { shop, locale }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: INVITATIONS }),
    });
}

export function useRevokeInvitation() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<void, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate("DELETE", `team/invitations/${id}`, { shop, locale }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: INVITATIONS }),
    });
}

/** `POST team/leave`: the member leaves this shop (the last owner cannot). */
export function useLeaveShop() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, void>({
        mutationFn: () => apiMutate("POST", "team/leave", { shop, locale }),
    });
}

/** `POST team/transfer-ownership { member_id, reauth_token }`: hand the shop to another member. */
export function useTransferOwnership() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<unknown, Error, { member_id: number; reauth_token: string }>({
        mutationFn: (body) => apiMutate("POST", "team/transfer-ownership", { shop, locale, body }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: MEMBERS }),
    });
}

/** `POST shop/close { confirm_slug, reauth_token, reason? }`: the owner closes the shop. */
export function useCloseShop() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, { confirm_slug: string; reauth_token: string; reason?: string }>({
        mutationFn: (body) => apiMutate("POST", "shop/close", { shop, locale, body }),
    });
}
