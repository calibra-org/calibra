import cache from "@adonisjs/cache/services/main";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import Banner from "#models/banner";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { bannerHrefs } from "#services/merchandising/banner_links";
import { PLACEMENTS, type PlacementDefinition, type PlacementKey, placementFor } from "#services/merchandising/placements";
import { currentTenantId, maybeTenantId } from "#services/tenant_context";
import BannerTransformer, { type StorefrontBannerEntry } from "#transformers/banner_transformer";

/**
 * Merchandising banners: the admin's reads (writes moved to the storefront Composer; the banner
 * sections adopt these rows into the design) and the storefront's cached read. Every query
 * filters on the active tenant explicitly on top of RLS (like `#services/reorder_service`), so a
 * foreign id is a 404 even on a connection that bypasses RLS.
 */

/** Restricts a banner query to the active tenant and loads what the transformers read. */
function scoped(query: ModelQueryBuilderContract<typeof Banner>): ModelQueryBuilderContract<typeof Banner> {
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where("banners.tenant_id", String(tenantId));
    return query.preload("translations").preload("desktopMedia").preload("mobileMedia");
}

export async function findBanner(id: number): Promise<Banner | null> {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    return scoped(Banner.query().where("id", id)).first();
}

/** One placement's banners in display order. */
export async function listBanners(placement: PlacementKey): Promise<Banner[]> {
    return scoped(Banner.query().where("placement", placement)).orderBy("position", "asc").orderBy("id", "asc");
}

/** How many banners each placement holds (capacity checks + the placements overview). */
export async function placementCounts(): Promise<Map<string, Banner[]>> {
    const rows = await scoped(Banner.query()).orderBy("position", "asc").orderBy("id", "asc");
    const byPlacement = new Map<string, Banner[]>();
    for (const row of rows) byPlacement.set(row.placement, [...(byPlacement.get(row.placement) ?? []), row]);
    return byPlacement;
}

/** One placement as the storefront reads it. */
export interface StorefrontPlacement {
    key: string;
    layout: PlacementDefinition["layout"];
    desktop_aspect: { width: number; height: number };
    mobile_aspect: { width: number; height: number };
    banners: StorefrontBannerEntry["banner"][];
}

/** Whether a cached entry's window is open at `now` (`ends_at` exclusive). */
export function isWithinWindow(entry: Pick<StorefrontBannerEntry, "starts_at" | "ends_at">, now: Date): boolean {
    const t = now.getTime();
    if (entry.starts_at !== null && Date.parse(entry.starts_at) > t) return false;
    if (entry.ends_at !== null && Date.parse(entry.ends_at) <= t) return false;
    return true;
}

/**
 * Every placement with the banners live at `now`. The enabled banners (schedule included) are
 * cached per tenant + locale and busted by every admin write (`CacheTags.storefrontBanners`); the
 * schedule window is applied per request, so a cached entry never serves an expired banner or hides
 * one whose window just opened.
 */
export async function loadStorefrontPlacements(locale: string, now: Date): Promise<StorefrontPlacement[]> {
    const tenantId = currentTenantId();
    const entries = await cache.getOrSet({
        key: CacheKeys.storefront.banners(tenantId, locale),
        ttl: "10m",
        grace: "24h",
        tags: [CacheTags.storefrontBanners(tenantId)],
        factory: async () => {
            const rows = await scoped(Banner.query().where("is_active", true).whereNotNull("desktop_media_id"))
                .orderBy("position", "asc")
                .orderBy("id", "asc");
            const hrefs = await bannerHrefs(rows, locale);
            return rows
                .map((row, index) => new BannerTransformer(row).forStorefront(locale, hrefs[index] ?? null))
                .filter((entry): entry is StorefrontBannerEntry => entry !== null);
        },
    });
    return PLACEMENTS.map((placement) => ({
        key: placement.key,
        layout: placement.layout,
        desktop_aspect: { ...placement.desktop },
        mobile_aspect: { ...placement.mobile },
        banners: entries
            .filter((entry) => entry.placement === placement.key && isWithinWindow(entry, now))
            .map((entry) => entry.banner),
    }));
}

export { placementFor };
