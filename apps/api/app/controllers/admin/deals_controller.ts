import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import Deal from "#models/deal";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import {
    applyDealWrite,
    bulkCreateDeals,
    findDeal,
    listDeals,
    variationLabels,
} from "#services/merchandising/deal_admin_service";
import { DEAL_STATUSES, type DealStatus, dealStatus } from "#services/merchandising/deal_rules";
import { reorderSiblings, withReorderErrors } from "#services/reorder_service";
import { currentTenantId } from "#services/tenant_context";
import DealTransformer from "#transformers/deal_transformer";
import {
    adminDealBulkValidator,
    adminDealCreateValidator,
    adminDealListValidator,
    adminDealReorderValidator,
    adminDealUpdateValidator,
} from "#validators/admin/deal_validator";

/**
 * Admin CRUD over the shop's curated deals (Marketing → Deals). The list is the whole set in
 * drag-and-drop order — no pagination, the order is the merchandising — with per-status counts for
 * the filter tabs. Every effective write is audited and busts the storefront's deal + product
 * caches; a write that changes nothing does neither.
 */
export default class AdminDealsController {
    /** `GET /api/v1/admin/deals?status=live` — every deal (or one status) in display order. */
    async index(ctx: HttpContext) {
        const { status = "all" } = await adminDealListValidator.validate(ctx.request.qs());
        const now = DateTime.utc();
        const rows = await listDeals();
        const counts = Object.fromEntries([["all", rows.length], ...DEAL_STATUSES.map((s) => [s, 0])]) as Record<
            DealStatus | "all",
            number
        >;
        for (const row of rows) counts[dealStatus(row, now)] += 1;
        const visible = status === "all" ? rows : rows.filter((row) => dealStatus(row, now) === status);
        const labels = await variationLabels(visible, ctx.i18n.locale);
        return {
            data: visible.map((row) => new DealTransformer(row, ctx.i18n.locale, now, labels).toObject()),
            meta: { counts },
        };
    }

    async show(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        return { data: await this.present(ctx, row) };
    }

    /** New deals join the end of the list. */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminDealCreateValidator);
        const deal = new Deal();
        await applyDealWrite(ctx, deal, payload);
        await recordAudit({
            ctx,
            action: "deals.create",
            entityKind: "deal",
            entityId: deal.id,
            payload: {
                product_id: payload.product_id,
                variation_id: payload.variation_id ?? null,
                deal_price: payload.deal_price,
            },
        });
        await CacheInvalidation.dealsChanged(currentTenantId(), [deal.productId]);
        ctx.response.status(201);
        return { data: await this.present(ctx, (await findDeal(Number(deal.id)))!) };
    }

    /** Partial update; repeating the stored values writes nothing and records no audit row. */
    async update(ctx: HttpContext) {
        const deal = await this.findOrFail(ctx);
        const payload = await ctx.request.validateUsing(adminDealUpdateValidator);
        const changed = await applyDealWrite(ctx, deal, payload);
        if (changed) {
            await recordAudit({
                ctx,
                action: "deals.update",
                entityKind: "deal",
                entityId: deal.id,
                payload: { fields: Object.keys(payload) },
            });
            await CacheInvalidation.dealsChanged(currentTenantId(), [deal.productId]);
        }
        return { data: await this.present(ctx, (await findDeal(Number(deal.id)))!) };
    }

    async destroy(ctx: HttpContext) {
        const deal = await this.findOrFail(ctx);
        const productId = deal.productId;
        await deal.delete();
        await recordAudit({
            ctx,
            action: "deals.delete",
            entityKind: "deal",
            entityId: deal.id,
            payload: { product_id: Number(productId) },
        });
        await CacheInvalidation.dealsChanged(currentTenantId(), [productId]);
        return ctx.response.status(204);
    }

    /** `POST /api/v1/admin/deals/reorder` — every deal, in its new order. */
    async reorder(ctx: HttpContext) {
        const { ids } = await ctx.request.validateUsing(adminDealReorderValidator);
        const { changed } = await withReorderErrors(ctx, () => reorderSiblings({ model: Deal, attribute: "position", ids }));
        if (changed) {
            await recordAudit({ ctx, action: "deals.reorder", entityKind: "deal", entityId: null, payload: { ids } });
            await CacheInvalidation.dealsChanged(currentTenantId(), []);
        }
        return this.index(ctx);
    }

    /**
     * `POST /api/v1/admin/deals/bulk` — one deal per product with a shared window and price rule
     * (fixed, or a percent off each regular price). Products that cannot take it are `skipped` with
     * their rule; `dry_run` previews the computed prices without writing.
     */
    async bulk(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminDealBulkValidator);
        const rows = await bulkCreateDeals(ctx, payload);
        const created = rows.filter((row) => row.status === "created");
        if (created.length > 0) {
            await recordAudit({
                ctx,
                action: "deals.bulk_create",
                entityKind: "deal",
                entityId: null,
                payload: { deal_ids: created.map((row) => row.deal_id), pricing: payload.pricing },
            });
            await CacheInvalidation.dealsChanged(
                currentTenantId(),
                created.map((row) => row.product_id),
            );
        }
        return { data: rows };
    }

    private async present(ctx: HttpContext, row: Deal) {
        const labels = await variationLabels([row], ctx.i18n.locale);
        return new DealTransformer(row, ctx.i18n.locale, DateTime.utc(), labels).toObject();
    }

    private async findOrFail(ctx: HttpContext): Promise<Deal> {
        const row = await findDeal(Number(ctx.params.id));
        if (!row) throw new ResourceNotFoundException(ctx.i18n.t("messages.errors.deals.not_found", {}, "Deal not found"));
        return row;
    }
}
