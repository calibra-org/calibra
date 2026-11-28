"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { platformGet, platformSend } from "#/lib/api-client";
import type { Plan } from "#/lib/types";

import type { Envelope } from "./tenants";

export function usePlans() {
    return useQuery({
        queryKey: ["plans"],
        queryFn: () => platformGet<Envelope<Plan[]>>("plans").then((r) => r.data),
    });
}

export interface PlanInput {
    key?: string;
    name?: string;
    db_tier?: string;
    is_default?: boolean;
    limits?: Record<string, number>;
}

export function useSavePlan() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, input }: { id?: number; input: PlanInput }) =>
            id
                ? platformSend<Envelope<Plan>>("PATCH", `plans/${id}`, input).then((r) => r.data)
                : platformSend<Envelope<Plan>>("POST", "plans", input).then((r) => r.data),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["plans"] }),
    });
}
