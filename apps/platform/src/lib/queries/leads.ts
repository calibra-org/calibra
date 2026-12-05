"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { platformGet, platformSend } from "#/lib/api-client";
import type { Lead, LeadListMeta, LeadStatus } from "#/lib/types";

import { useListQuery } from "./list-query";

/** The status tabs above the leads list; `all` sends no `status` filter. */
export const LEAD_TABS = ["all", "new", "contacted", "converted", "spam"] as const;
export type LeadTab = (typeof LEAD_TABS)[number];

/** Every status an operator can set from the row select, in the order the select lists them. */
export const LEAD_STATUSES = ["new", "contacted", "converted", "spam"] as const satisfies readonly LeadStatus[];

/** Toolbar state for the leads list, serialized to the API's `page` / `limit` / `q` / `status`. */
export interface LeadsQuery {
    page: number;
    q?: string;
    tab?: LeadTab;
    limit?: number;
}

export type LeadsPage = { data: Lead[]; meta: LeadListMeta };

/** `GET /api/v1/platform/leads` query string. The server sorts newest first, so no `sort[]` is sent. */
export function leadsQueryString(query: LeadsQuery): string {
    const params = new URLSearchParams();
    params.set("page", String(query.page));
    params.set("limit", String(query.limit ?? 25));
    if (query.q) params.set("q", query.q);
    if (query.tab && query.tab !== "all") params.set("status", query.tab);
    return params.toString();
}

export function useLeads(query: LeadsQuery) {
    return useListQuery({
        queryKey: ["leads", query],
        queryFn: () => platformGet<LeadsPage>(`leads?${leadsQueryString(query)}`),
    });
}

export type LeadUpdate = { status?: LeadStatus; note?: string | null };

/**
 * Swap the saved row into every cached leads page so the row's committed value moves at once (the
 * status select's settle hook compares against it), then refetch: a status change moves the tab
 * counts and can drop the row out of the current tab.
 */
function useApplyLead() {
    const qc = useQueryClient();
    return (lead: Lead) => {
        qc.setQueriesData<LeadsPage>({ queryKey: ["leads"] }, (page) =>
            page ? { ...page, data: page.data.map((row) => (row.id === lead.id ? lead : row)) } : page,
        );
        void qc.invalidateQueries({ queryKey: ["leads"] });
    };
}

/** `PATCH /api/v1/platform/leads/:id`. A value the lead already holds is a server-side no-op. */
function patchLead(id: number, input: LeadUpdate) {
    return platformSend<{ data: Lead; changed: boolean }>("PATCH", `leads/${id}`, input).then((r) => r.data);
}

/**
 * The row's status select, fed by `useSettleMutation`: quiet on success (the select already shows
 * the value), the global error toast on failure (a 409 `E_LEAD_DUPLICATE` carries its own message),
 * after which the settle hook falls back to the committed status.
 */
export function useUpdateLeadStatus() {
    const apply = useApplyLead();
    return useMutation({
        mutationFn: ({ id, status }: { id: number; status: LeadStatus }) => patchLead(id, { status }),
        onSuccess: apply,
    });
}

/**
 * The row's note: a discrete save on blur / Enter, acknowledged with a toast. The caller passes the
 * toast title so this module reads no message namespace (every page imports `#/lib/queries`).
 */
export function useUpdateLeadNote(savedMessage: string) {
    const apply = useApplyLead();
    return useMutation({
        meta: { successMessage: savedMessage },
        mutationFn: ({ id, note }: { id: number; note: string | null }) => patchLead(id, { note }),
        onSuccess: apply,
    });
}
