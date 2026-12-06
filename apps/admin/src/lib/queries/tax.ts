"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";

export type AdminTaxClass = AdminSchemas["schemas"]["AdminTaxClass"];
export type AdminTaxRate = AdminSchemas["schemas"]["AdminTaxRate"];
export type AdminTaxRateInput = AdminSchemas["schemas"]["AdminTaxRateInput"];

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
        queryFn: ({ signal }) => apiGet<ListEnvelope<AdminTaxClass>>("tax-classes", { locale, signal, query: { limit: 500 } }),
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
    const shop = useShopSlug();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: (body: TaxClassInput) => apiMutate<{ data: AdminTaxClass }>("POST", "tax-classes", { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateTaxClass() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: Partial<TaxClassInput> }) =>
            apiMutate<{ data: AdminTaxClass }>("PATCH", `tax-classes/${id}`, { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useDeleteTaxClass() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `tax-classes/${id}`, { shop, locale }),
        onSuccess: invalidate,
    });
}

const RATES_KEY = (locale: string, taxClassId: number | null) => [...TAX_ROOT, "rates", { locale, taxClassId }] as const;

/**
 * Tax rates in calculator order (`priority`, `ordering`), optionally narrowed to one class through
 * the TableView `filter[]` grammar. Pass `null` for every class.
 */
export function useTaxRates(taxClassId: number | null) {
    const locale = useLocale();
    return useListQuery({
        queryKey: RATES_KEY(locale, taxClassId),
        queryFn: ({ signal }) =>
            apiGet<ListEnvelope<AdminTaxRate>>("tax-rates", {
                locale,
                signal,
                query: {
                    limit: 500,
                    "filter[]": taxClassId === null ? undefined : `tax_class_id:eq:${taxClassId}`,
                },
            }),
        select: (res) => res.data ?? [],
    });
}

/**
 * Persists the drag-and-drop order of one class's rates (`POST /admin/tax-rates/reorder`). The cached
 * list for that class is reordered on mutate and restored on failure. `taxClassId` must be set — the
 * "all classes" view does not reorder.
 */
export function useReorderTaxRates(taxClassId: number | null) {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    const invalidate = useInvalidateTax();
    const key = RATES_KEY(locale, taxClassId);
    return useMutation({
        mutationFn: (ids: number[]) =>
            apiMutate<ListEnvelope<AdminTaxRate>>("POST", "tax-rates/reorder", {
                shop,
                locale,
                body: { tax_class_id: taxClassId, ids },
            }),
        onMutate: async (ids) => {
            await qc.cancelQueries({ queryKey: key });
            const previous = qc.getQueryData<ListEnvelope<AdminTaxRate>>(key);
            if (previous) {
                const byId = new Map(previous.data.map((row) => [row.id, row]));
                const reordered = ids.flatMap((id, index) => {
                    const row = byId.get(id);
                    return row ? [{ ...row, ordering: index }] : [];
                });
                qc.setQueryData<ListEnvelope<AdminTaxRate>>(key, { ...previous, data: reordered });
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(key, context.previous);
        },
        onSettled: invalidate,
    });
}

export function useCreateTaxRate() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: (body: AdminTaxRateInput) => apiMutate<{ data: AdminTaxRate }>("POST", "tax-rates", { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useUpdateTaxRate() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminTaxRateInput }) =>
            apiMutate<{ data: AdminTaxRate }>("PATCH", `tax-rates/${id}`, { shop, locale, body }),
        onSuccess: invalidate,
    });
}

export function useDeleteTaxRate() {
    const locale = useLocale();
    const shop = useShopSlug();
    const invalidate = useInvalidateTax();
    return useMutation({
        mutationFn: (id: number) => apiMutate<void>("DELETE", `tax-rates/${id}`, { shop, locale }),
        onSuccess: invalidate,
    });
}
