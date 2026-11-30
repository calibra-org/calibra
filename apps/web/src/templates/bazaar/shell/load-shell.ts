import "server-only";
import { cache } from "react";

import { getBrands, getCategories } from "#/lib/data";
import { loadDeliverTo } from "#/lib/page-models/deliver-to";
import { requireTenant } from "#/lib/tenant/current-tenant";

import { buildCategoryTree, type CategoryNode } from "../lib/category-tree";

import type { ShopBrand } from "./brand";
import type { DeliverToData } from "./deliver-to";
import type { SearchBrand } from "./use-search-controller";

/** What the bazaar shell (header, footer, menus) renders from, loaded once per request. */
export interface ShellData {
    brand: ShopBrand;
    tree: CategoryNode[];
    /** Named brands (search suggestions). */
    brands: SearchBrand[];
    deliverTo: DeliverToData;
}

/**
 * Load the shell's data in parallel: the tenant's branding, the category tree (mega menu, category
 * browser, search, footer), and the deliver-to state. React `cache` dedupes it within a request, so
 * pages that also need the tree (`getBazaarShell()` again) cost nothing extra.
 */
export const getBazaarShell = cache(async (): Promise<ShellData> => {
    const [tenant, categories, deliverTo, brands] = await Promise.all([
        requireTenant(),
        getCategories(),
        loadDeliverTo(),
        getBrands(),
    ]);
    const branding = tenant.branding;
    return {
        brand: { name: branding?.name || tenant.name, logoUrl: branding?.logoUrl ?? null, tagline: branding?.tagline || null },
        tree: buildCategoryTree(categories),
        brands: brands
            .filter((b) => (b.name ?? "").trim() !== "")
            .map((b) => ({ value: b.slug ?? String(b.id), label: b.name!.trim() })),
        deliverTo,
    };
});
