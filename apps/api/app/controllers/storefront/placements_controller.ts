import type { HttpContext } from "@adonisjs/core/http";

import { loadStorefrontPlacements } from "#services/merchandising/banner_service";

export default class StorefrontPlacementsController {
    /**
     * GET /api/v1/storefront/placements — every merchandising placement of the shop with the banners
     * live right now (active, desktop artwork present, inside their schedule window), in the
     * merchant's order. Images are the ORIGINAL artwork URLs plus their pixel size; the storefront
     * resizes them. Placements without live banners come back with an empty list, so the storefront
     * can fall back to its generated hero.
     */
    async index(ctx: HttpContext) {
        return { data: await loadStorefrontPlacements(ctx.i18n.locale, new Date()) };
    }
}
