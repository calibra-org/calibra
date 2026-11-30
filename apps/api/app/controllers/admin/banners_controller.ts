import type { HttpContext } from "@adonisjs/core/http";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import Banner from "#models/banner";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import {
    applyBannerWrite,
    assertCapacity,
    findBanner,
    listBanners,
    placementCounts,
} from "#services/merchandising/banner_service";
import { PLACEMENTS, bannerStatus, placementFor } from "#services/merchandising/placements";
import { reorderSiblings, withReorderErrors } from "#services/reorder_service";
import { currentTenantId } from "#services/tenant_context";
import BannerTransformer from "#transformers/banner_transformer";
import {
    adminBannerCreateValidator,
    adminBannerListValidator,
    adminBannerReorderValidator,
    adminBannerUpdateValidator,
} from "#validators/admin/banner_validator";

/**
 * Admin CRUD over the shop's merchandising banners (Storefront → Banners). A placement's banners
 * are one small ordered set (capped by the placement's `maxBanners`), so the list is the whole set
 * in display order — no pagination — and the order is set by drag and drop through `reorder`.
 * Every effective write is audited and busts the storefront's cached placements; a write that
 * changes nothing does neither.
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

    /** New banners join the end of their placement. */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminBannerCreateValidator);
        await assertCapacity(ctx, placementFor(payload.placement));
        const banner = new Banner();
        await applyBannerWrite(ctx, banner, payload);
        await recordAudit({
            ctx,
            action: "banners.create",
            entityKind: "banner",
            entityId: banner.id,
            payload: { placement: payload.placement },
        });
        await CacheInvalidation.bannersChanged(currentTenantId());
        const fresh = (await findBanner(Number(banner.id)))!;
        ctx.response.status(201);
        return { data: new BannerTransformer(fresh).forAdmin(new Date()) };
    }

    /** Partial update; repeating the stored values writes nothing and records no audit row. */
    async update(ctx: HttpContext) {
        const banner = await this.findOrFail(ctx);
        const payload = await ctx.request.validateUsing(adminBannerUpdateValidator);
        const changed = await applyBannerWrite(ctx, banner, payload);
        if (changed) {
            await recordAudit({
                ctx,
                action: "banners.update",
                entityKind: "banner",
                entityId: banner.id,
                payload: { fields: Object.keys(payload) },
            });
            await CacheInvalidation.bannersChanged(currentTenantId());
        }
        const fresh = (await findBanner(Number(banner.id)))!;
        return { data: new BannerTransformer(fresh).forAdmin(new Date()) };
    }

    async destroy(ctx: HttpContext) {
        const banner = await this.findOrFail(ctx);
        const placement = banner.placement;
        await banner.delete();
        await recordAudit({ ctx, action: "banners.delete", entityKind: "banner", entityId: banner.id, payload: { placement } });
        await CacheInvalidation.bannersChanged(currentTenantId());
        return ctx.response.status(204);
    }

    /** `POST /api/v1/admin/banners/reorder` — every banner of one placement, in its new order. */
    async reorder(ctx: HttpContext) {
        const { placement, ids } = await ctx.request.validateUsing(adminBannerReorderValidator);
        const { changed } = await withReorderErrors(ctx, () =>
            reorderSiblings({
                model: Banner,
                attribute: "position",
                ids,
                scope: (query) => query.where("placement", placement),
            }),
        );
        if (changed) {
            await recordAudit({
                ctx,
                action: "banners.reorder",
                entityKind: "banner",
                entityId: null,
                payload: { placement, ids },
            });
            await CacheInvalidation.bannersChanged(currentTenantId());
        }
        const now = new Date();
        const rows = await listBanners(placement);
        return { data: rows.map((row) => new BannerTransformer(row).forAdmin(now)) };
    }

    private async findOrFail(ctx: HttpContext): Promise<Banner> {
        const row = await findBanner(Number(ctx.params.id));
        if (!row) {
            throw new ResourceNotFoundException(ctx.i18n.t("messages.errors.banners.not_found", {}, "Banner not found"));
        }
        return row;
    }
}
