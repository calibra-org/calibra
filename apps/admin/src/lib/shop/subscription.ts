import "server-only";
import type { AdminSchemas } from "@raayti/sdk";

import { apiServer } from "#/lib/api";

/** The shop's own subscription (`GET /api/v1/admin/subscription`). */
export type ShopSubscription = AdminSchemas["schemas"]["AdminSubscription"];

/**
 * The shop's subscription for the trial banner and `/subscription`. Resilient like `getShopInfo`:
 * a failed call returns `null`, so the shell renders without the banner instead of failing.
 */
export async function getShopSubscription(shop: string): Promise<ShopSubscription | null> {
    try {
        const api = await apiServer(shop);
        const { data } = await api.admin.GET("/api/v1/admin/subscription");
        return data?.data ?? null;
    } catch {
        return null;
    }
}
