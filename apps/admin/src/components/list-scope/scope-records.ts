"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { useCustomerDisplay } from "#/components/CustomerDisplayName";
import { productLookupEntry } from "#/lib/adapters/reviews";
import { customerRecordIdentity } from "#/lib/customer-display";
import { apiGet } from "#/lib/queries/api-client";
import { useCoupon } from "#/lib/queries/coupons";
import { useCustomer } from "#/lib/queries/customers";
import { useTaxClasses } from "#/lib/queries/tax";

/** What a scope bar shows about its record: the name, and a thumbnail when the record has one. */
export interface ScopeRecord {
    name: string;
    image?: string | null;
}

interface ProductSummaryEnvelope {
    data: { id: number; featured_image_url: string | null; translations: { locale: string; name: string; slug: string }[] }[];
}

/** One product's name and thumbnail for a scope bar: a one-row `view=summary` read, not the full record. */
export function useProductScopeRecord(id: number | null): ScopeRecord | undefined {
    const locale = useLocale() as Locale;
    const { data } = useQuery({
        queryKey: ["admin", "scope", "product", { locale, id }],
        queryFn: () =>
            apiGet<ProductSummaryEnvelope>("products", {
                locale,
                query: { ids: String(id), view: "summary", limit: 1, with_trashed: true },
            }),
        enabled: id !== null,
        staleTime: 5 * 60 * 1000,
    });
    if (data === undefined) return undefined;
    const row = data.data[0];
    if (row === undefined) return { name: `#${id}` };
    const entry = productLookupEntry(row);
    return { name: entry.name[locale] || entry.name.fa || `#${id}`, image: entry.image ?? null };
}

/** One customer's display name (the shared name → phone → email chain). */
export function useCustomerScopeRecord(id: number | null): ScopeRecord | undefined {
    const display = useCustomerDisplay();
    const { data, isError } = useCustomer(id);
    if (isError) return { name: `#${id}` };
    if (data === undefined) return undefined;
    if (data === null) return { name: `#${id}` };
    return { name: display(customerRecordIdentity(data)).text };
}

/** One coupon's code. */
export function useCouponScopeRecord(id: number | null): ScopeRecord | undefined {
    const { data, isError } = useCoupon(id);
    if (isError) return { name: `#${id}` };
    if (data === undefined) return undefined;
    return { name: data.code };
}

/** One tax class's name, from the classes list the rates page already loads. */
export function useTaxClassScopeRecord(id: number | null): ScopeRecord | undefined {
    const { data } = useTaxClasses();
    if (id === null || data === undefined) return undefined;
    return { name: data.find((c) => c.id === id)?.name ?? `#${id}` };
}

export type TaxonomyScopeKind = "categories" | "brands" | "tags";

interface TaxonomyEnvelope {
    data: {
        id: number;
        name?: string | Record<string, string> | null;
        translations?: { locale: string; name: string }[];
        image_url?: string | null;
    }[];
}

/** One category's, brand's or tag's name for a scope bar. */
export function useTaxonomyScopeRecord(kind: TaxonomyScopeKind, id: number | null): ScopeRecord | undefined {
    const locale = useLocale() as Locale;
    const { data } = useQuery({
        queryKey: ["admin", "scope", kind, { locale, id }],
        queryFn: () => apiGet<TaxonomyEnvelope>(kind, { locale, query: { "filter[]": `id:in:${id}`, limit: 1 } }),
        enabled: id !== null,
        staleTime: 5 * 60 * 1000,
    });
    if (data === undefined) return undefined;
    const row = data.data[0];
    if (row === undefined) return { name: `#${id}` };
    return { name: taxonomyName(row, locale) ?? `#${id}`, image: row.image_url ?? null };
}

function taxonomyName(row: TaxonomyEnvelope["data"][number], locale: Locale): string | null {
    if (typeof row.name === "string" && row.name.length > 0) return row.name;
    if (row.name !== null && typeof row.name === "object") return row.name[locale] ?? row.name.fa ?? null;
    return row.translations?.find((t) => t.locale === locale)?.name ?? row.translations?.[0]?.name ?? null;
}
