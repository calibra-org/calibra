"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { platformGet, platformSend } from "#/lib/api-client";
import type { MemberRole, PaginationMeta, PlatformAccount, PlatformAccountDetail, ShopInvitation, ShopMember } from "#/lib/types";

import { useListQuery } from "./list-query";
import { type Envelope, invalidateTenant } from "./tenants";

/** Every role a shop member can hold, highest first (the role select lists them in this order). */
export const MEMBER_ROLES = ["owner", "admin", "staff"] as const satisfies readonly MemberRole[];

const MEMBERS_KEY = (tenantId: number | string) => ["tenant-members", String(tenantId)] as const;
const ACCOUNT_KEY = (accountId: number | string) => ["account", String(accountId)] as const;

export type ShopMembersPage = { data: ShopMember[]; meta: { invitations: ShopInvitation[] } };

/** A shop's live members (owners first) and its pending invitations. */
export function useShopMembers(tenantId: number | string) {
    return useQuery({
        queryKey: MEMBERS_KEY(tenantId),
        queryFn: () => platformGet<ShopMembersPage>(`tenants/${tenantId}/members`),
    });
}

/** Refreshes a shop's team, its header (owner card, counts) and every account view that lists it. */
function useInvalidateTeam(tenantId: number | string) {
    const qc = useQueryClient();
    return () => {
        void qc.invalidateQueries({ queryKey: MEMBERS_KEY(tenantId) });
        void qc.invalidateQueries({ queryKey: ["account"] });
        void qc.invalidateQueries({ queryKey: ["accounts"] });
        invalidateTenant(qc, tenantId);
    };
}

export type AddMemberInput = { email: string; role: MemberRole; mode: "attach" | "invite" };

/** Attach an account with a verified email, or send an invitation the person accepts. */
export function useAddShopMember(tenantId: number | string) {
    const invalidate = useInvalidateTeam(tenantId);
    return useMutation({
        mutationFn: (input: AddMemberInput) =>
            platformSend<Envelope<{ member: ShopMember | null; invitation: ShopInvitation | null }>>(
                "POST",
                `tenants/${tenantId}/members`,
                input,
            ).then((r) => r.data),
        onSuccess: invalidate,
    });
}

/** Change a member's role; the API answers `changed: false` for the same role and 409 for the last owner. */
export function useChangeMemberRole(tenantId: number | string) {
    const invalidate = useInvalidateTeam(tenantId);
    return useMutation({
        mutationFn: ({ memberId, role }: { memberId: number; role: MemberRole }) =>
            platformSend<Envelope<{ member: ShopMember; changed: boolean }>>("PATCH", `tenants/${tenantId}/members/${memberId}`, {
                role,
            }).then((r) => r.data),
        onSettled: invalidate,
    });
}

/** Remove a member (soft); the account lives on. The API refuses the last owner. */
export function useRemoveShopMember(tenantId: number | string) {
    const invalidate = useInvalidateTeam(tenantId);
    return useMutation({
        mutationFn: (memberId: number) => platformSend<void>("DELETE", `tenants/${tenantId}/members/${memberId}`),
        onSuccess: invalidate,
    });
}

/** Re-send a pending invitation with a fresh link and expiry. */
export function useResendShopInvitation(tenantId: number | string) {
    const invalidate = useInvalidateTeam(tenantId);
    return useMutation({
        mutationFn: (invitationId: number) =>
            platformSend<Envelope<ShopInvitation>>("POST", `tenants/${tenantId}/invitations/${invitationId}/resend`).then(
                (r) => r.data,
            ),
        onSuccess: invalidate,
    });
}

/** Withdraw a pending invitation; its link stops working at once. */
export function useRevokeShopInvitation(tenantId: number | string) {
    const invalidate = useInvalidateTeam(tenantId);
    return useMutation({
        mutationFn: (invitationId: number) => platformSend<void>("DELETE", `tenants/${tenantId}/invitations/${invitationId}`),
        onSuccess: invalidate,
    });
}

/** Toolbar state for the accounts list, serialized to the API's `page` / `limit` / `q`. */
export interface AccountsQuery {
    page: number;
    q?: string;
    limit?: number;
}

export type AccountsPage = { data: PlatformAccount[]; meta: PaginationMeta };

/** `GET /api/v1/platform/accounts` query string (newest first is the server's default sort). */
export function accountsQueryString(query: AccountsQuery): string {
    const params = new URLSearchParams();
    params.set("page", String(query.page));
    params.set("limit", String(query.limit ?? 25));
    if (query.q) params.set("q", query.q);
    return params.toString();
}

export function useAccounts(query: AccountsQuery) {
    return useListQuery({
        queryKey: ["accounts", query],
        queryFn: () => platformGet<AccountsPage>(`accounts?${accountsQueryString(query)}`),
    });
}

/** One account with every membership and its shop usage. */
export function useAccount(accountId: number | string | null) {
    return useQuery({
        queryKey: ACCOUNT_KEY(accountId ?? "none"),
        queryFn: () => platformGet<Envelope<PlatformAccountDetail>>(`accounts/${accountId}`).then((r) => r.data),
        enabled: accountId !== null,
    });
}

/** Writes the fresh detail into the cache and refreshes the lists and teams that show the account. */
function useApplyAccount() {
    const qc = useQueryClient();
    return (account: PlatformAccountDetail) => {
        qc.setQueryData(ACCOUNT_KEY(account.id), account);
        void qc.invalidateQueries({ queryKey: ["accounts"] });
        void qc.invalidateQueries({ queryKey: ["tenant-members"] });
    };
}

export type AccountUpdate = { max_shops?: number | null; deactivated?: boolean };

/** `max_shops` (a number overrides the default, `null` returns to it) and `deactivated`. */
export function useUpdateAccount(accountId: number) {
    const apply = useApplyAccount();
    return useMutation({
        mutationFn: (patch: AccountUpdate) =>
            platformSend<Envelope<{ account: PlatformAccountDetail; changed: boolean }>>(
                "PATCH",
                `accounts/${accountId}`,
                patch,
            ).then((r) => r.data),
        onSuccess: (result) => apply(result.account),
    });
}

/** A new one-time password; signs the person out of every shop and device. */
export function useResetAccountCredentials(accountId: number) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (reason: string) =>
            platformSend<Envelope<{ temporary_password: string }>>("POST", `accounts/${accountId}/reset-credentials`, {
                reason,
            }).then((r) => r.data),
        onSuccess: () => void qc.invalidateQueries({ queryKey: ACCOUNT_KEY(accountId) }),
    });
}
