import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";

import { CacheTags, tenantSegment } from "#services/cache_keys";
import { BRANDING_GROUP } from "#services/storefront_branding_service";

/** The shop's own public face on its maintenance 503: the brand name and logo, nothing of Raayti's. */
export interface PausedShopFace {
    name: string;
    logo_url: string | null;
}

/**
 * Reads the branding name and logo of a shop the request gate is turning away. The gate runs before
 * any tenant transaction exists, so this reads on `postgres_admin` with an explicit tenant filter on
 * both `settings` and `media` (never another shop's row). Cached a minute under the storefront tenant
 * tag, which a branding publish busts, and the tenant registry tag. Any failure falls back to the
 * tenant's display name without a logo: the 503 must always answer.
 */
export async function pausedShopFace(tenantId: number | string, fallbackName: string): Promise<PausedShopFace> {
    try {
        return await cache.getOrSet({
            key: `${tenantSegment(tenantId)}:storefront:paused-face`,
            ttl: "60s",
            tags: [CacheTags.storefrontTenant(tenantId), CacheTags.tenants],
            factory: async () => {
                const admin = db.connection("postgres_admin");
                const rows = (await admin
                    .from("settings")
                    .where("tenant_id", String(tenantId))
                    .where("group_key", BRANDING_GROUP)
                    .whereIn("key", ["name", "logo_media_id"])
                    .select("key", "value")) as Array<{ key: string; value: unknown }>;
                const byKey = new Map(rows.map((row) => [row.key, row.value]));
                const name = byKey.get("name");
                const logoId = byKey.get("logo_media_id");
                let logoUrl: string | null = null;
                if (typeof logoId === "number" && Number.isFinite(logoId)) {
                    const media = await admin
                        .from("media")
                        .where("tenant_id", String(tenantId))
                        .where("id", logoId)
                        .select("url")
                        .first();
                    logoUrl = typeof media?.url === "string" ? media.url : null;
                }
                return { name: typeof name === "string" && name.length > 0 ? name : fallbackName, logo_url: logoUrl };
            },
        });
    } catch {
        return { name: fallbackName, logo_url: null };
    }
}
