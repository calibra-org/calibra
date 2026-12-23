import "server-only";
import { cache } from "react";

import { editorContext } from "#/composer/runtime/resolve-design";
import { getCategories, getDraftDesign, getShopProfile } from "#/lib/data";
import { loadDeliverTo } from "#/lib/page-models/deliver-to";

import { withCategoryIconNodes } from "../lib/category-icon-nodes";
import { buildCategoryTree, type CategoryNode } from "../lib/category-tree";

import type { ShopBrand } from "./brand";
import type { DeliverToData } from "./deliver-to";

/**
 * What the bazaar shell (header, footer, menus) renders from, loaded once per request. PUBLIC only:
 * the same for every shopper of the shop, so it can be cached per shop. The personal parts (the
 * deliver-to choice, the account menu) load separately ({@link getShellDeliverTo}).
 */
export interface ShellData {
    brand: ShopBrand;
    tree: CategoryNode[];
    /**
     * Personal recommendations are live for this shop (the owner's switch × the platform rollout, the
     * API's `recs_active`). A shop-level fact, part of the cached shell: when `false` every personal
     * section renders its plain public form, with no island, reserved line or request.
     */
    recsActive: boolean;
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
 * Load the shell's data in parallel: the tenant's branding and the category tree (mega menu, category
 * browser, search, footer — with each category's icon geometry resolved on the server). React
 * `cache` dedupes it within a request, so pages that also need the tree (`getBazaarShell()` again)
 * cost nothing extra. Brand suggestions for the search come from `/api/suggest` as the shopper
 * types, not with every page.
 */
export const getBazaarShell = cache(async (): Promise<ShellData> => {
    const [tenant, categories] = await Promise.all([getShopProfile(), getCategories()]);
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
        recsActive: tenant.recs_active === true,
    };
});

/**
 * PERSONAL: the shopper's deliver-to state (header bar, the product page's shipping row). The
 * list of cities the sheet picks from is not part of it: the sheet fetches it when it opens
 * (`/api/regions/places`), so a page view asks for it only when the saved choice needs a province name.
 */
export const getShellDeliverTo = cache((): Promise<DeliverToData> => loadDeliverTo({ regions: "when-needed" }));
