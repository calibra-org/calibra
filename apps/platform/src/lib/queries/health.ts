"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { platformGet, platformSend } from "#/lib/api-client";
import type { TenantHealth } from "#/lib/types";

import { type Envelope, invalidateTenant } from "./tenants";

export function useTenantHealth(id: number | string) {
    return useQuery({
        queryKey: ["tenant-health", String(id)],
        queryFn: () => platformGet<Envelope<TenantHealth>>(`tenants/${id}/health`).then((r) => r.data),
    });
}

/** Recompute now (server rate-limits to one per 30s per shop → toast via the global handler). */
export function useRecomputeHealth(id: number | string) {
    const qc = useQueryClient();
    const t = useTranslations("Health");
    return useMutation({
        meta: { successMessage: t("recomputed") },
        mutationFn: () => platformSend<Envelope<TenantHealth>>("POST", `tenants/${id}/health/recompute`).then((r) => r.data),
        onSuccess: (data) => {
            qc.setQueryData(["tenant-health", String(id)], data);
            invalidateTenant(qc, id);
            qc.invalidateQueries({ queryKey: ["overview-attention"] });
        },
    });
}
