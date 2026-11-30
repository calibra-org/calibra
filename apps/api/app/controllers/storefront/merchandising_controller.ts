import type { HttpContext } from "@adonisjs/core/http";

import { loadHomeCollections, loadStorefrontCollection } from "#services/merchandising/collection_service";
import { loadStorefrontDeals } from "#services/merchandising/deal_storefront_service";

/** Bounds for the `limit` query params. */
const DEALS_LIMIT = { fallback: 20, max: 50 };
const HOME_RAIL_LIMIT = { fallback: 12, max: 24 };

function boundedInt(raw: unknown, fallback: number, max: number): number {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) return fallback;
    return Math.min(max, n);
}

/**
 * Public merchandising reads: the deals block (home rail + `/deals` header and category tabs), a
 * collection's header (`/collections/<slug>`) and the home collection rails. Products of a
 * collection page come from `GET /products?collection=<slug>` so the page reuses the listing.
 */
export default class StorefrontMerchandisingController {
    /** `GET /api/v1/storefront/deals?category=&limit=` — curated deals, else the automatic fallback. */
    async deals(ctx: HttpContext) {
        const category = Number(ctx.request.input("category"));
        const data = await loadStorefrontDeals(
            {
                category: Number.isInteger(category) && category > 0 ? category : null,
                limit: boundedInt(ctx.request.input("limit"), DEALS_LIMIT.fallback, DEALS_LIMIT.max),
            },
            ctx.i18n.locale,
        );
        return { data };
    }

    /** `GET /api/v1/collections/:slug` — a public collection's header; 404 when missing or private. */
    async collection(ctx: HttpContext) {
        const data = await loadStorefrontCollection(String(ctx.params.slug ?? ""), ctx.i18n.locale);
        if (data === null) {
            return ctx.response.status(404).json({
                errors: [
                    {
                        code: "E_NOT_FOUND",
                        message: ctx.i18n.t("messages.errors.collections.not_found", {}, "Collection not found"),
                    },
                ],
            });
        }
        return { data };
    }

    /** `GET /api/v1/storefront/home-collections?limit=` — the collections shown as home rails. */
    async homeCollections(ctx: HttpContext) {
        const data = await loadHomeCollections(
            ctx.i18n.locale,
            boundedInt(ctx.request.input("limit"), HOME_RAIL_LIMIT.fallback, HOME_RAIL_LIMIT.max),
        );
        return { data };
    }
}
