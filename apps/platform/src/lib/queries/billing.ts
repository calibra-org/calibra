"use client";

import { keepPreviousData, type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { platformGet, platformSend } from "#/lib/api-client";
import type {
    BillingCycle,
    BillingSettings,
    OverviewAttention,
    Subscription,
    SubscriptionListItem,
    SubscriptionListMeta,
} from "#/lib/types";

import { type Envelope, invalidateTenant } from "./tenants";

/**
 * Billing query hooks: settings, subscriptions (and, from M4, invoices + payments). Every billing
 * mutation invalidates the billing lists, the shop and the overview rollups via
 * {@link invalidateBilling}.
 */

/** Invalidate everything a billing write can move. */
export function invalidateBilling(qc: QueryClient, tenantId?: number | string): void {
    qc.invalidateQueries({ queryKey: ["subscriptions"] });
    qc.invalidateQueries({ queryKey: ["invoices"] });
    qc.invalidateQueries({ queryKey: ["invoice"] });
    qc.invalidateQueries({ queryKey: ["payments"] });
    qc.invalidateQueries({ queryKey: ["overview-attention"] });
    if (tenantId !== undefined) {
        qc.invalidateQueries({ queryKey: ["subscription", String(tenantId)] });
        qc.invalidateQueries({ queryKey: ["lifecycle", String(tenantId)] });
        invalidateTenant(qc, tenantId);
    } else {
        qc.invalidateQueries({ queryKey: ["subscription"] });
        qc.invalidateQueries({ queryKey: ["tenants"] });
        qc.invalidateQueries({ queryKey: ["overview"] });
    }
}

/** "Needs attention" lists for the overview (billing + maintenance; certs / quiet shops later). */
export function useOverviewAttention() {
    return useQuery({
        queryKey: ["overview-attention"],
        queryFn: () => platformGet<Envelope<OverviewAttention>>("overview/attention").then((r) => r.data),
    });
}

export function useBillingSettings() {
    return useQuery({
        queryKey: ["billing-settings"],
        queryFn: () => platformGet<Envelope<BillingSettings>>("billing/settings").then((r) => r.data),
    });
}

export type BillingSettingsInput = Partial<Omit<BillingSettings, "updated_at" | "display_currency">>;

/** Save one settings card. Field errors render inline, so the global toast is skipped. */
export function useUpdateBillingSettings() {
    const qc = useQueryClient();
    const t = useTranslations("Settings");
    return useMutation({
        meta: { inlineErrors: true, successMessage: t("saved") },
        mutationFn: (input: BillingSettingsInput) =>
            platformSend<Envelope<BillingSettings>>("PATCH", "billing/settings", input).then((r) => r.data),
        onSuccess: (data) => qc.setQueryData(["billing-settings"], data),
    });
}

export function useSubscription(tenantId: number | string) {
    return useQuery({
        queryKey: ["subscription", String(tenantId)],
        queryFn: () => platformGet<Envelope<Subscription>>(`tenants/${tenantId}/subscription`).then((r) => r.data),
    });
}

export interface SubscriptionInput {
    plan_id?: number;
    billing_cycle?: BillingCycle;
    effective?: "now" | "next_period";
    price_override?: number | null;
    auto_invoice?: boolean;
    billing_name?: string | null;
    billing_email?: string | null;
    billing_phone?: string | null;
    notes?: string | null;
}

/**
 * Edit the subscription. Returns `{ data, hint }` — `hint = consider_manual_invoice` when an
 * immediate change raised the price (no proration in v1).
 */
export function useUpdateSubscription(tenantId: number | string, options: { inline?: boolean } = {}) {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: options.inline === true },
        mutationFn: (input: SubscriptionInput) =>
            platformSend<{ data: Subscription; hint: string | null }>("PATCH", `tenants/${tenantId}/subscription`, input),
        onSuccess: (res) => {
            qc.setQueryData(["subscription", String(tenantId)], res.data);
            invalidateBilling(qc, tenantId);
        },
    });
}

export type SubscriptionAction =
    | { action: "cancel"; at_period_end: boolean; reason: string }
    | { action: "reactivate"; billing_cycle?: BillingCycle }
    | { action: "extend-trial"; until: string };

/** Cancel / reactivate / extend the trial. Dialogs render the server message inline. */
export function useSubscriptionAction(tenantId: number | string) {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: ({ action, ...body }: SubscriptionAction) =>
            platformSend<Envelope<Subscription>>("POST", `tenants/${tenantId}/subscription/${action}`, body).then((r) => r.data),
        onSuccess: (data) => {
            qc.setQueryData(["subscription", String(tenantId)], data);
            invalidateBilling(qc, tenantId);
        },
    });
}

export interface SubscriptionsQuery {
    page: number;
    q?: string;
    tab?: string;
    autoInvoiceOff?: boolean;
    limit?: number;
}

export function useSubscriptions(query: SubscriptionsQuery) {
    const params = new URLSearchParams();
    params.set("page", String(query.page));
    params.set("limit", String(query.limit ?? 25));
    if (query.q) params.set("q", query.q);
    if (query.tab && query.tab !== "all") params.set("tab", query.tab);
    if (query.autoInvoiceOff) params.append("filter[]", "auto_invoice:eq:false");
    return useQuery({
        queryKey: ["subscriptions", query],
        queryFn: () =>
            platformGet<{ data: SubscriptionListItem[]; meta: SubscriptionListMeta }>(`subscriptions?${params.toString()}`),
        placeholderData: keepPreviousData,
    });
}
