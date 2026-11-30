"use server";

import { refreshServerRendered } from "#/actions/refresh-render";
import { type ActionResult, fail, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import type { Product } from "#/lib/data";
import { sessionToken } from "#/lib/session";

/**
 * Recently viewed. Signed-in shoppers' views are recorded on the API; guests keep theirs in the
 * browser, load the cards through {@link loadProductsByIds}, and hand the list over in one batch
 * after sign-in ({@link mergeRecentlyViewed}).
 */

/** Record a product-page view for the signed-in shopper (a no-op for guests). */
export async function recordView(productId: number): Promise<void> {
    if (!(await sessionToken())) return;
    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/account/recently-viewed", { body: { items: [{ product_id: productId }] } });
    } catch {
        /** Best effort: a missed view never bothers the shopper. */
    }
}

/** Merge a guest's browser list into the account (right after sign-in). */
export async function mergeRecentlyViewed(items: { product_id: number; viewed_at: string }[]): Promise<boolean> {
    if (items.length === 0 || !(await sessionToken())) return false;
    try {
        const api = await apiServer();
        await api.storefront.POST("/api/v1/account/recently-viewed", { body: { items: items.slice(0, 50) } });
        return true;
    } catch {
        return false;
    }
}

/** Clear the signed-in shopper's history. */
export async function clearRecentlyViewed(): Promise<ActionResult<null>> {
    try {
        const api = await apiServer();
        await api.storefront.DELETE("/api/v1/account/recently-viewed");
        await refreshServerRendered();
        return ok(null);
    } catch (error) {
        return fail(error, "account");
    }
}

/** Storefront cards for a guest's browser list, in the list's order (unknown / unpublished ids drop out). */
export async function loadProductsByIds(ids: number[]): Promise<Product[]> {
    const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 24);
    if (unique.length === 0) return [];
    try {
        const api = await apiServer();
        const { data } = await api.storefront.GET("/api/v1/products", {
            params: { query: { include: unique.join(","), limit: unique.length } },
        });
        const byId = new Map((data?.data ?? []).map((product) => [product.id, product]));
        return unique.map((id) => byId.get(id)).filter((product): product is Product => product !== undefined);
    } catch {
        return [];
    }
}
