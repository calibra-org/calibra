"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { platformGet, platformSend } from "#/lib/api-client";
import type {
    MetricsRange,
    OwnerCredentials,
    OwnerInvite,
    Overview,
    ProvisionedTenant,
    ShopOwner,
    TenantDetail,
    TenantListItem,
    TenantListMeta,
    TenantMetrics,
} from "#/lib/types";

import { useListQuery } from "./list-query";

/** Single envelope unwrap helper — every control-plane response is `{ data, … }`. */
export type Envelope<T> = { data: T };

/** Toolbar state for the fleet list, serialized to the TableView wire grammar. */
export interface TenantsQuery {
    page: number;
    q?: string;
    status?: string;
    planId?: number;
    sort?: string;
    /** Lifecycle tab (`live` = active + suspended, the server default). */
    tab?: string;
    limit?: number;
    billing?: "overdue" | "flagged";
    health?: "healthy" | "warning" | "critical" | "unknown";
    /** Only shops in maintenance mode. */
    maintenance?: boolean;
    /** Self-serve signups or console-provisioned shops only. */
    source?: "self_serve" | "console";
}

function tenantsQueryString(query: TenantsQuery): string {
    const params = new URLSearchParams();
    params.set("page", String(query.page));
    params.set("limit", String(query.limit ?? 20));
    if (query.q) params.set("q", query.q);
    if (query.tab) params.set("tab", query.tab);
    if (query.billing) params.set("billing", query.billing);
    if (query.health) params.set("health", query.health);
    if (query.source) params.set("source", query.source);
    if (query.maintenance) params.append("filter[]", "maintenance_mode:eq:true");
    if (query.status) params.append("filter[]", `status:eq:${query.status}`);
    if (query.planId) params.append("filter[]", `plan_id:eq:${query.planId}`);
    if (query.sort) params.append("sort[]", query.sort);
    return params.toString();
}

/** Invalidate everything a tenant write can change (detail, list, overview rollups). */
export function invalidateTenant(qc: ReturnType<typeof useQueryClient>, id: number | string): void {
    qc.invalidateQueries({ queryKey: ["tenant", String(id)] });
    qc.invalidateQueries({ queryKey: ["tenant-signup", String(id)] });
    qc.invalidateQueries({ queryKey: ["tenants"] });
    qc.invalidateQueries({ queryKey: ["overview"] });
}

export function useOverview() {
    return useQuery({
        queryKey: ["overview"],
        queryFn: () => platformGet<Envelope<Overview>>("overview").then((r) => r.data),
    });
}

export function useTenants(query: TenantsQuery) {
    return useListQuery({
        queryKey: ["tenants", query],
        queryFn: () => platformGet<{ data: TenantListItem[]; meta: TenantListMeta }>(`tenants?${tenantsQueryString(query)}`),
    });
}

/** One shop's detail. `null` disables the query (the top bar asks only on a shop route). */
export function useTenant(id: number | string | null) {
    return useQuery({
        queryKey: ["tenant", String(id)],
        queryFn: () => platformGet<Envelope<TenantDetail>>(`tenants/${id}`).then((r) => r.data),
        enabled: id !== null,
    });
}

export function useTenantMetrics(id: number | string, range: MetricsRange) {
    return useListQuery({
        queryKey: ["tenant-metrics", String(id), range],
        scope: String(id),
        queryFn: () => platformGet<Envelope<TenantMetrics>>(`tenants/${id}/metrics?range=${range}`).then((r) => r.data),
    });
}

export interface ProvisionInput {
    slug: string;
    name: string;
    plan_key: string;
    currency_code: string;
    primary_locale?: string;
    template_key?: string;
    owner_email?: string;
    owner_phone?: string;
    send_invite?: boolean;
    billing_cycle?: "monthly" | "yearly";
    trial_days?: number;
    price_override?: number | null;
    billing_email?: string | null;
    setup_fee?: number;
}

/** Provision a shop. Field errors render inline on the form, so the global toast is skipped. */
export function useProvisionTenant() {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: (input: ProvisionInput) =>
            platformSend<Envelope<ProvisionedTenant>>("POST", "tenants", input).then((r) => r.data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["tenants"] });
            qc.invalidateQueries({ queryKey: ["overview"] });
        },
    });
}

/** Profile edits (name / template / currency / plan). */
export function useUpdateTenant(id: number | string) {
    const qc = useQueryClient();
    const t = useTranslations("Toasts");
    return useMutation({
        meta: { successMessage: t("shopSaved") },
        mutationFn: (patch: Record<string, unknown>) =>
            platformSend<Envelope<TenantDetail>>("PATCH", `tenants/${id}`, patch).then((r) => r.data),
        onSuccess: () => invalidateTenant(qc, id),
    });
}

export function useAttachDomain(id: number | string) {
    const qc = useQueryClient();
    const t = useTranslations("Toasts");
    return useMutation({
        meta: { successMessage: t("domainAttached") },
        mutationFn: (domain: string) =>
            platformSend<Envelope<{ cname_target?: string }>>("POST", `tenants/${id}/domains`, { domain }).then((r) => r.data),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["tenant", String(id)] }),
    });
}

export function useDetachDomain(id: number | string) {
    const qc = useQueryClient();
    const t = useTranslations("Toasts");
    return useMutation({
        meta: { successMessage: t("domainDetached") },
        mutationFn: (domainId: number) => platformSend("DELETE", `tenants/${id}/domains/${domainId}`),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["tenant", String(id)] }),
    });
}

export function useRecheckDomain(id: number | string) {
    const qc = useQueryClient();
    const t = useTranslations("Toasts");
    return useMutation({
        meta: { successMessage: t("domainRechecked") },
        mutationFn: (domainId: number) => platformSend("POST", `tenants/${id}/domains/${domainId}/recheck`),
        /** A recheck also recomputes the shop's health server-side. */
        onSuccess: () => {
            invalidateTenant(qc, id);
            qc.invalidateQueries({ queryKey: ["tenant-health", String(id)] });
            qc.invalidateQueries({ queryKey: ["overview-attention"] });
        },
    });
}

export type ImpersonationGrant = { token: { value: string }; admin_url: string };

/**
 * Impersonation grant where the tenant id (and the audited reason) are mutate variables. Rows,
 * detail header and palette all act on arbitrary shops, so the id is supplied at call time.
 */
export function useImpersonateTenant() {
    return useMutation({
        mutationFn: ({ id, reason }: { id: number | string; reason?: string }) =>
            platformSend<Envelope<ImpersonationGrant>>("POST", `tenants/${id}/impersonate`, reason ? { reason } : {}).then(
                (r) => r.data,
            ),
    });
}

/**
 * Open an impersonation grant in a new admin tab (shared by rows, detail header, and the palette).
 * Targets the admin's `/api/impersonate` hand-off route, which exchanges the token for an
 * `admin_session` cookie and redirects into the dashboard — so the operator lands logged-in, not
 * on the login screen.
 */
export function openImpersonationTab(grant: ImpersonationGrant): void {
    const url = new URL("/api/impersonate", grant.admin_url);
    url.searchParams.set("token", grant.token.value);
    window.open(url.toString(), "_blank", "noopener");
}

/** Email the owner a fresh single-use set-password invite. */
export function useSendOwnerInvite(id: number | string) {
    return useMutation({
        mutationFn: () => platformSend<Envelope<OwnerInvite>>("POST", `tenants/${id}/owner/invite`).then((r) => r.data),
    });
}

const OWNERS_KEY = (id: number | string) => ["tenant-owners", String(id)] as const;

/** The shop's owners (its only admin accounts), oldest first. */
export function useShopOwners(id: number | string) {
    return useQuery({
        queryKey: OWNERS_KEY(id),
        queryFn: () => platformGet<Envelope<ShopOwner[]>>(`tenants/${id}/owners`).then((r) => r.data),
    });
}

/**
 * Add an owner by email. A new account's one-time password comes back once, for the hand-off card;
 * an existing verified account is attached with `credentials: null`.
 */
export function useAddShopOwner(id: number | string) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: { email: string; display_name?: string | null }) =>
            platformSend<Envelope<{ owner: ShopOwner; credentials: OwnerCredentials | null }>>(
                "POST",
                `tenants/${id}/owners`,
                input,
            ).then((r) => r.data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: OWNERS_KEY(id) });
            invalidateTenant(qc, id);
        },
    });
}

/** Remove (delete) an owner account; the API refuses the last one. */
export function useRemoveShopOwner(id: number | string) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (userId: number) => platformSend<Envelope<ShopOwner>>("DELETE", `tenants/${id}/owners/${userId}`),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: OWNERS_KEY(id) });
            invalidateTenant(qc, id);
        },
    });
}

/** Rotate the owner password; the returned secret is shown once in the hand-off card. */
export function useResetOwnerCredentials(id: number | string) {
    return useMutation({
        mutationFn: (reason: string) =>
            platformSend<Envelope<OwnerCredentials>>("POST", `tenants/${id}/owner/reset-credentials`, { reason }).then(
                (r) => r.data,
            ),
    });
}
