import "server-only";
import { apiServer } from "#/lib/api";

import type { ShopInfo } from "./shop-info";

/**
 * The shop's name and live storefront URL for the top bar (`GET /api/v1/admin/shop`). Resilient:
 * a failed call returns `null` and the top bar simply leaves out "View shop" and the shop name,
 * so a hiccup here never blocks the authenticated shell.
 */
export async function getShopInfo(shop: string): Promise<ShopInfo | null> {
    try {
        const api = await apiServer(shop);
        const { data } = await api.admin.GET("/api/v1/admin/shop");
        if (!data) return null;
        return { name: data.data.name, slug: data.data.slug, storefrontUrl: data.data.storefront_url };
    } catch {
        return null;
    }
}
