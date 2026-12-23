import "server-only";
import type { AdminSchemas } from "@raayti/sdk";

import { apiServer } from "#/lib/api";

/**
 * The setup guide for the dashboard's first paint (`GET /api/v1/admin/setup-guide`). Resilient like
 * `getShopSubscription`: a failed call returns `null` and the client asks again.
 */
export async function getSetupGuide(shop: string): Promise<AdminSchemas["schemas"]["AdminSetupGuide"] | null> {
    try {
        const api = await apiServer(shop);
        const { data } = await api.admin.GET("/api/v1/admin/setup-guide");
        return data?.data ?? null;
    } catch {
        return null;
    }
}
