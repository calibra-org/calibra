"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";

export type AdminTaxClass = AdminSchemas["schemas"]["AdminTaxClass"];

/** Create / update body for a tax class. */
export interface TaxClassInput {
    name: string;
    slug: string;
}

interface ListEnvelope<T> {
    data: T[];
}

const TAX_ROOT = ["admin", "tax"] as const;
const CLASSES_KEY = (locale: string) => [...TAX_ROOT, "classes", { locale }] as const;

/**
 * Every tax class with its live `rate_count`. The set is tiny by convention, so one request at the
 * endpoint's 500-row cap fetches it whole; shared by the classes table and the rate editor's class
 * picker.
 */
export function useTaxClasses() {
    const locale = useLocale();
    return useQuery({
        queryKey: CLASSES_KEY(locale),
        queryFn: ({ signal }) =>
            apiGet<ListEnvelope<AdminTaxClass>>("tax-classes", { locale, signal, query: { limit: 500, "sort[]": "name:asc" } }),
        select: (res) => res.data ?? [],
    });
}

/** Any tax write can change class rate counts, so every mutation refreshes the whole tax subtree. */
function useInvalidateTax() {
    const qc = useQueryClient();
    return () => qc.invalidateQueries({ queryKey: TAX_ROOT });
}

export function useCreateTaxClass() {
    const locale = useLocale();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: (body: TaxClassInput) => apiMutate<{ data: AdminTaxClass }>("POST", "tax-classes", { locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateTaxClass() {
    const locale = useLocale();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: Partial<TaxClassInput> }) =>
            apiMutate<{ data: AdminTaxClass }>("PATCH", `tax-classes/${id}`, { locale, body }),
        onSuccess: invalidate,
    });
}

export function useDeleteTaxClass() {
    const locale = useLocale();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `tax-classes/${id}`, { locale }),
        onSuccess: invalidate,
    });
}
