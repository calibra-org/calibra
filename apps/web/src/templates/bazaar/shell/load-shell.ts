import "server-only";
import { cache } from "react";

import { editorContext } from "#/composer/runtime/resolve-design";
import { getBrands, getCategories, getDraftDesign } from "#/lib/data";
import { loadDeliverTo } from "#/lib/page-models/deliver-to";
import { requireTenant } from "#/lib/tenant/current-tenant";

import { withCategoryIconNodes } from "../lib/category-icon-nodes";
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
 * In the Composer's canvas frame the shell shows the DRAFT identity (name, tagline, logo from the
 * theme panel); shoppers (no editor session) get `null` without any extra request.
 */
async function draftBrand(fallbackName: string): Promise<ShopBrand | null> {
    if (!(await editorContext("bazaar"))) return null;
    const draft = await getDraftDesign();
    if (!draft) return null;
    const identity = draft.document.theme.identity;
    const logo = identity.logo ? draft.refs.media[String(identity.logo.media_id)] : undefined;
    return { name: identity.name || fallbackName, logoUrl: logo?.url ?? null, tagline: identity.tagline || null };
}

/**
 * Load the shell's data in parallel: the tenant's branding, the category tree (mega menu, category
 * browser, search, footer — with each category's icon geometry resolved on the server), and the
 * deliver-to state. React `cache` dedupes it within a request, so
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
    const tree = await withCategoryIconNodes(buildCategoryTree(categories));
    const published: ShopBrand = {
        name: branding?.name || tenant.name,
        logoUrl: branding?.logoUrl ?? null,
        tagline: branding?.tagline || null,
    };
    return {
        brand: (await draftBrand(tenant.name)) ?? published,
        tree,
        brands: brands
            .filter((b) => (b.name ?? "").trim() !== "")
            .map((b) => ({ value: b.slug ?? String(b.id), label: b.name!.trim() })),
        deliverTo,
    };
});
