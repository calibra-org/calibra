import type { HttpContext } from "@adonisjs/core/http";

import { ComposerRuleException, ResourceNotFoundException } from "#exceptions/domain_exceptions";
import type Banner from "#models/banner";
import { findBanner, listBanners, placementCounts } from "#services/merchandising/banner_service";
import { PLACEMENTS, bannerStatus } from "#services/merchandising/placements";
import BannerTransformer from "#transformers/banner_transformer";
import { adminBannerListValidator } from "#validators/admin/banner_validator";

/**
 * The shop's legacy merchandising banners (the retired Storefront → Banners tab). Banners are now
 * edited on their section in the storefront Composer (draft → publish → versions), which adopts
 * these rows into the design the first time a banner section is opened. The reads stay for that
 * adoption and for support; every write answers `410 E_MOVED_TO_COMPOSER` and changes nothing.
 */
export default class AdminBannersController {
    /** `GET /api/v1/admin/banner-placements` — the placement registry with each placement's counts. */
    async placements() {
        const now = new Date();
        const byPlacement = await placementCounts();
        return {
            data: PLACEMENTS.map((placement) => {
                const rows = byPlacement.get(placement.key) ?? [];
                const live = rows.filter(
                    (row) =>
                        bannerStatus(
                            {
                                isActive: row.isActive,
                                hasDesktopImage: row.desktopMediaId !== null && row.desktopMedia !== null,
                                startsAt: row.startsAt?.toJSDate() ?? null,
                                endsAt: row.endsAt?.toJSDate() ?? null,
                            },
                            now,
                        ) === "live",
                ).length;
                return {
                    key: placement.key,
                    layout: placement.layout,
                    max_banners: placement.maxBanners,
                    desktop: { ...placement.desktop },
                    mobile: { ...placement.mobile },
                    banner_count: rows.length,
                    live_count: live,
                };
            }),
        };
    }

    /** `GET /api/v1/admin/banners?placement=home_hero` — one placement's banners in display order. */
    async index(ctx: HttpContext) {
        const { placement } = await adminBannerListValidator.validate(ctx.request.qs());
        const now = new Date();
        const rows = await listBanners(placement);
        return { data: rows.map((row) => new BannerTransformer(row).forAdmin(now)) };
    }

    async show(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        return { data: new BannerTransformer(row).forAdmin(new Date()) };
    }

    /** `POST /banners`, `PATCH|DELETE /banners/:id`, `POST /banners/reorder` — retired. */
    async moved(ctx: HttpContext): Promise<never> {
        throw new ComposerRuleException(
            "E_MOVED_TO_COMPOSER",
            ctx.i18n.t(
                "messages.errors.banners.moved_to_composer",
                {},
                "Banners are now edited on the shop itself: open Customize shop.",
            ),
            410,
        );
    }

    private async findOrFail(ctx: HttpContext): Promise<Banner> {
        const row = await findBanner(Number(ctx.params.id));
        if (!row) {
            throw new ResourceNotFoundException(ctx.i18n.t("messages.errors.banners.not_found", {}, "Banner not found"));
        }
        return row;
    }
}
