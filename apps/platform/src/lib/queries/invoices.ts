"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { platformGet, platformSend } from "#/lib/api-client";
import type { Invoice, InvoiceListItem, InvoiceListMeta, Paginated, Payment, PaymentRecorded } from "#/lib/types";

import { invalidateBilling } from "./billing";
import { useListQuery } from "./list-query";
import type { Envelope } from "./tenants";

/** Invoices + payments hooks. Every mutation invalidates the billing caches for the shop. */

export interface InvoicesQuery {
    page: number;
    q?: string;
    tab?: string;
    kind?: string;
    /** Inclusive `issued_at` range (`YYYY-MM-DD`). */
    issuedFrom?: string;
    issuedTo?: string;
    limit?: number;
}

function invoicesQs(query: InvoicesQuery): string {
    const params = new URLSearchParams();
    params.set("page", String(query.page));
    params.set("limit", String(query.limit ?? 25));
    if (query.q) params.set("q", query.q);
    if (query.tab && query.tab !== "all") params.set("tab", query.tab);
    if (query.kind) params.append("filter[]", `kind:eq:${query.kind}`);
    if (query.issuedFrom) params.append("filter[]", `issued_at:gte:${query.issuedFrom}`);
    if (query.issuedTo) params.append("filter[]", `issued_at:lte:${query.issuedTo}T23:59:59`);
    return params.toString();
}

/** Fleet invoices, or one shop's when `tenantId` is given. */
export function useInvoices(query: InvoicesQuery, tenantId?: number | string) {
    const base = tenantId === undefined ? "invoices" : `tenants/${tenantId}/invoices`;
    return useListQuery({
        queryKey: ["invoices", tenantId === undefined ? "all" : String(tenantId), query],
        scope: tenantId === undefined ? "all" : String(tenantId),
        queryFn: () => platformGet<{ data: InvoiceListItem[]; meta: InvoiceListMeta }>(`${base}?${invoicesQs(query)}`),
    });
}

export function useInvoice(id: number | string | null) {
    return useQuery({
        queryKey: ["invoice", String(id)],
        queryFn: () => platformGet<Envelope<Invoice>>(`invoices/${id}`).then((r) => r.data),
        enabled: id !== null,
    });
}

export interface InvoiceLineInput {
    kind: "plan" | "setup" | "discount" | "adjustment" | "custom";
    description: string;
    quantity: number;
    unit_amount: number;
}

export interface InvoiceInput {
    tenant_id: number;
    kind: "manual" | "setup";
    lines: InvoiceLineInput[];
    due_at?: string | null;
    notes?: string | null;
    internal_note?: string | null;
    issue: boolean;
}

/** Draft-only edit (`PATCH /invoices/:id`); every key optional. */
export type InvoicePatch = Partial<Pick<InvoiceInput, "lines" | "due_at" | "notes" | "internal_note">>;

/** Create (`{ input }`) or edit a draft (`{ id, patch }`). Field errors render in the caller. */
export function useSaveInvoice() {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: (arg: { input: InvoiceInput } | { id: number; patch: InvoicePatch }) => {
            if ("patch" in arg)
                return platformSend<Envelope<Invoice>>("PATCH", `invoices/${arg.id}`, arg.patch).then((r) => r.data);
            return platformSend<Envelope<Invoice>>("POST", "invoices", arg.input).then((r) => r.data);
        },
        onSuccess: (invoice) => {
            qc.setQueryData(["invoice", String(invoice.id)], invoice);
            invalidateBilling(qc, invoice.tenant.id);
        },
    });
}

export type InvoiceAction =
    | { action: "issue"; due_at?: string | null }
    | { action: "void"; reason: string }
    | { action: "mark-uncollectible"; reason: string }
    | { action: "reopen" }
    | { action: "delete" };

/** State transitions on one invoice. Failures toast globally unless the dialog shows them. */
export function useInvoiceAction(options: { inline?: boolean } = {}) {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: options.inline === true },
        mutationFn: ({ id, tenantId: _tenantId, request }: { id: number; tenantId: number; request: InvoiceAction }) => {
            if (request.action === "delete") return platformSend("DELETE", `invoices/${id}`);
            const { action, ...body } = request;
            return platformSend<Envelope<Invoice>>("POST", `invoices/${id}/${action}`, body);
        },
        onSuccess: (_res, { id, tenantId, request }) => {
            if (request.action === "delete") qc.removeQueries({ queryKey: ["invoice", String(id)] });
            invalidateBilling(qc, tenantId);
        },
    });
}

/** Manual reminder (409 within the hour, 422 without a billing email — both toast globally). */
export function useSendReminder() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id }: { id: number; tenantId: number }) =>
            platformSend<Envelope<Invoice>>("POST", `invoices/${id}/send-reminder`, {}).then((r) => r.data),
        onSuccess: (invoice) => {
            qc.setQueryData(["invoice", String(invoice.id)], invoice);
            invalidateBilling(qc, invoice.tenant.id);
        },
    });
}

export interface PaymentInput {
    amount: number;
    method: "card_to_card" | "bank_transfer" | "cash" | "other";
    reference?: string | null;
    paid_on: string;
    payer_name?: string | null;
    receipt_note?: string | null;
    allow_duplicate_reference?: boolean;
}

/** Record a payment. The sheet handles the duplicate-reference 409 and field errors itself. */
export function useRecordPayment() {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: ({ invoiceId, input }: { invoiceId: number; input: PaymentInput }) =>
            platformSend<Envelope<PaymentRecorded>>("POST", `invoices/${invoiceId}/payments`, input).then((r) => r.data),
        onSuccess: (res) => {
            qc.setQueryData(["invoice", String(res.invoice.id)], res.invoice);
            invalidateBilling(qc, res.invoice.tenant.id);
        },
    });
}

export function useReversePayment() {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: ({ id, reason }: { id: number; reason: string }) =>
            platformSend<Envelope<Payment>>("POST", `payments/${id}/reverse`, { reason }).then((r) => r.data),
        onSuccess: (payment) => invalidateBilling(qc, payment.tenant.id),
    });
}

export interface PaymentsQuery {
    page: number;
    q?: string;
    method?: string;
    tenantId?: number;
    limit?: number;
}

export function usePayments(query: PaymentsQuery) {
    const params = new URLSearchParams();
    params.set("page", String(query.page));
    params.set("limit", String(query.limit ?? 25));
    if (query.q) params.set("q", query.q);
    if (query.method) params.append("filter[]", `method:eq:${query.method}`);
    if (query.tenantId) params.append("filter[]", `tenant_id:eq:${query.tenantId}`);
    return useListQuery({
        queryKey: ["payments", query],
        queryFn: () => platformGet<Paginated<Payment>>(`payments?${params.toString()}`),
    });
}
