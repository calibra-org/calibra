"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { platformGet, platformSend } from "#/lib/api-client";
import type { ImpersonationEvent, LifecycleEvent, Paginated, TenantDetail } from "#/lib/types";

import { type Envelope, invalidateTenant } from "./tenants";

export type ReasonCode = "non_payment" | "client_request" | "abuse" | "migration" | "technical" | "other";

export type LifecycleRequest =
    | { action: "suspend"; reason_code: ReasonCode; reason: string }
    | { action: "restore"; reason: string }
    | { action: "archive"; reason_code: ReasonCode; reason: string; confirm_slug: string; void_open_invoices?: boolean }
    | { action: "unarchive"; reason: string }
    | { action: "maintenance"; enabled: boolean; message?: string | null; until?: string | null };

/**
 * Run a lifecycle transition on any shop (detail header, list rows, palette). Field errors
 * (`confirm_slug`, `reason`) render inside the dialog, so the global toast is skipped; the dialog
 * shows the server message instead.
 */
export function useLifecycleTransition() {
    const qc = useQueryClient();
    return useMutation({
        meta: { inlineErrors: true },
        mutationFn: ({ id, request }: { id: number | string; request: LifecycleRequest }) => {
            const { action, ...body } = request;
            return platformSend<Envelope<TenantDetail>>("POST", `tenants/${id}/${action}`, body).then((r) => r.data);
        },
        onSuccess: (_data, { id }) => {
            invalidateTenant(qc, id);
            qc.invalidateQueries({ queryKey: ["lifecycle", String(id)] });
            qc.invalidateQueries({ queryKey: ["overview-attention"] });
        },
    });
}

export function useLifecycleEvents(id: number | string, page = 1) {
    return useQuery({
        queryKey: ["lifecycle", String(id), page],
        queryFn: () => platformGet<Paginated<LifecycleEvent>>(`tenants/${id}/lifecycle-events?page=${page}&limit=50`),
        placeholderData: keepPreviousData,
    });
}

export function useImpersonations(id: number | string, page = 1) {
    return useQuery({
        queryKey: ["impersonations", String(id), page],
        queryFn: () => platformGet<Paginated<ImpersonationEvent>>(`tenants/${id}/impersonations?page=${page}&limit=25`),
        placeholderData: keepPreviousData,
    });
}
