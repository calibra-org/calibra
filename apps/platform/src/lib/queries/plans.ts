"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { platformGet, platformSend } from "#/lib/api-client";
import type { Plan } from "#/lib/types";

import { useListQuery } from "./list-query";
import type { Envelope } from "./tenants";

/** Plans in `sort_order`. Archived plans only when `includeArchived` (pickers never pass it). */
export function usePlans(includeArchived = false) {
    return useListQuery({
        queryKey: ["plans", { includeArchived }],
        queryFn: () => platformGet<Envelope<Plan[]>>(`plans${includeArchived ? "?include_archived=1" : ""}`).then((r) => r.data),
    });
}

export interface PlanInput {
    key?: string;
    name?: string;
    description?: string | null;
    monthly_price?: number;
    yearly_price?: number;
    setup_fee?: number;
    trial_days?: number;
    db_tier?: "shared" | "dedicated";
    is_default?: boolean;
    limits?: Record<string, number>;
    confirm_db_tier_change?: boolean;
}

function useInvalidatePlans() {
    const qc = useQueryClient();
    return () => {
        qc.invalidateQueries({ queryKey: ["plans"] });
        qc.invalidateQueries({ queryKey: ["tenants"] });
    };
}

/**
 * Create (no `id`) or update a plan. Errors are rendered by the editor (field errors + the DB-tier
 * confirmation), so the global toast is skipped.
 */
export function useSavePlan() {
    const invalidate = useInvalidatePlans();
    const t = useTranslations("Plans");
    return useMutation({
        meta: { inlineErrors: true, successMessage: t("saved") },
        mutationFn: ({ id, input }: { id?: number; input: PlanInput }) =>
            id
                ? platformSend<Envelope<Plan>>("PATCH", `plans/${id}`, input).then((r) => r.data)
                : platformSend<Envelope<Plan>>("POST", "plans", input).then((r) => r.data),
        onSuccess: invalidate,
    });
}

/**
 * Persists the drag-and-drop catalogue order (`POST /plans/reorder`, every active plan id in its
 * new order). The cached active list is reordered on mutate and restored on failure; failures toast
 * through the global mutation handler. Pair it with `useSortableOrder` so a burst of drops sends one
 * request.
 */
export function useReorderPlans() {
    const qc = useQueryClient();
    const key = ["plans", { includeArchived: false }] as const;
    return useMutation({
        mutationFn: (ids: number[]) => platformSend<Envelope<Plan[]>>("POST", "plans/reorder", { ids }).then((r) => r.data),
        onMutate: async (ids) => {
            await qc.cancelQueries({ queryKey: key });
            const previous = qc.getQueryData<Plan[]>(key);
            if (previous) {
                const rank = new Map(ids.map((id, index) => [id, index]));
                qc.setQueryData<Plan[]>(
                    key,
                    [...previous]
                        .sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER))
                        .map((plan) => ({ ...plan, sort_order: rank.get(plan.id) ?? plan.sort_order })),
                );
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(key, context.previous);
        },
        onSettled: () => qc.invalidateQueries({ queryKey: ["plans"] }),
    });
}

/** One-click row actions: set default / archive / unarchive / delete. Failures toast globally. */
export function usePlanAction() {
    const invalidate = useInvalidatePlans();
    return useMutation({
        mutationFn: ({ id, action }: { id: number; action: "default" | "archive" | "unarchive" | "delete" }) => {
            if (action === "default") return platformSend("PATCH", `plans/${id}`, { is_default: true });
            if (action === "delete") return platformSend("DELETE", `plans/${id}`);
            return platformSend("POST", `plans/${id}/${action}`);
        },
        onSuccess: invalidate,
    });
}
