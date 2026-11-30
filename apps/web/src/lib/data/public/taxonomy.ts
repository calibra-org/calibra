import "server-only";
import type { StorefrontSchemas } from "@calibra/sdk";
import type { Locale } from "@calibra/shared/i18n";
import { cacheLife, cacheTag } from "next/cache";

import { isNotFound } from "#/lib/errors";

import { publicApi, type TenantKey } from "./client";
import { tagsFor, tenantTag } from "./tags";

type Schemas = StorefrontSchemas["schemas"];
export type Category = Schemas["Category"];
export type Brand = Schemas["Brand"];
export type Attribute = Schemas["Attribute"];
export type AttributeTerm = Schemas["AttributeTerm"];

/** Every category (flat, `parent_id` links them), in the shop's menu order. */
export async function categories(tenant: TenantKey, locale: Locale): Promise<Category[]> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "categories")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/categories");
    return (data?.data ?? []).slice().sort((a, b) => a.menu_order - b.menu_order);
}

/** A category by its localized slug, or `null` (cached too: a later category write busts it). */
export async function categoryBySlug(tenant: TenantKey, locale: Locale, slug: string): Promise<Category | null> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "categories")));
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/categories/{slug}", {
            params: { path: { slug } },
        });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
}

/** The shop's brands. */
export async function brands(tenant: TenantKey, locale: Locale): Promise<Brand[]> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "taxonomy")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/brands");
    return data?.data ?? [];
}

/** Attributes with their terms in menu order (`include=terms`: one call, not one per attribute). */
export async function attributesWithTerms(
    tenant: TenantKey,
    locale: Locale,
): Promise<{ attribute: Attribute; terms: AttributeTerm[] }[]> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "taxonomy")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/attributes", {
        params: { query: { include: "terms" } },
    });
    return (data?.data ?? []).map(({ terms, ...attribute }) => ({
        attribute,
        terms: (terms ?? []).slice().sort((a, b) => a.menu_order - b.menu_order),
    }));
}
