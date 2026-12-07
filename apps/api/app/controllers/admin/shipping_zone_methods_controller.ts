import type { HttpContext } from "@adonisjs/core/http";

import { BusinessRuleException, ResourceConflictException, ResourceNotFoundException } from "#exceptions/domain_exceptions";
import ShippingMethod from "#models/shipping_method";
import ShippingZone from "#models/shipping_zone";
import ShippingZoneMethod from "#models/shipping_zone_method";
import { recordAudit } from "#services/admin_audit_log_service";
import { BudgetService } from "#services/ai/budget_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { ReorderMismatchError, type ReorderResult, reorderSiblings } from "#services/reorder_service";
import { SHIPPING_TOTAL_BUCKET_MINOR } from "#services/shipping_rate_service";
import { currentTenantId } from "#services/tenant_context";
import { collection, resource } from "#transformers/api_envelope";
import ShippingZoneMethodTransformer, { readZoneMethodSettings } from "#transformers/shipping_zone_method_transformer";
import {
    adminShippingZoneMethodCreateValidator,
    adminShippingZoneMethodReorderValidator,
    adminShippingZoneMethodUpdateValidator,
} from "#validators/admin/shipping_validator";

type SettingsPayload = { cost?: number; min_amount?: number; taxable?: boolean };

/**
 * Admin CRUD over the methods offered inside one shipping zone (`shipping_zone_methods`) — the exact
 * rows `enumerateShippingRates` reads at checkout: enabled instances in `ordering` order, priced from
 * `settings.cost` (or `settings.min_amount` for `free_shipping`), titled by `title_override` falling
 * back to the method default. Every effective write invalidates the cached rates (`shipping:zones`).
 */
export default class AdminShippingZoneMethodsController {
    async index(ctx: HttpContext) {
        const zone = await this.findZone(ctx);
        const rows = await ShippingZoneMethod.query()
            .where("zone_id", Number(zone.id))
            .preload("method", (q) => q.preload("translations"))
            .orderBy([
                { column: "ordering", order: "asc" },
                { column: "id", order: "asc" },
            ]);
        const { data } = await collection<unknown>(
            ShippingZoneMethodTransformer.transform(rows, ctx.i18n.locale).useVariant("forAdmin"),
        );
        return { data };
    }

    async store(ctx: HttpContext) {
        const zone = await this.findZone(ctx);
        const payload = await ctx.request.validateUsing(adminShippingZoneMethodCreateValidator);
        const method = await ShippingMethod.find(payload.method_id);
        if (!method) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.shipping.method_not_found", {}, "Shipping method not found"),
                "shipping_zone_method.method.unknown",
                { field: "method_id" },
            );
        }
        const existing = await ShippingZoneMethod.query()
            .where("zone_id", Number(zone.id))
            .where("method_id", Number(method.id))
            .first();
        if (existing) {
            throw new ResourceConflictException(
                ctx.i18n.t("messages.errors.shipping.zone_method_exists", {}, "This zone already offers that method"),
                { field: "method_id" },
            );
        }
        const settings = this.mergeSettings(ctx, method.code, {}, payload.settings ?? {});
        const last = await ShippingZoneMethod.query().where("zone_id", Number(zone.id)).max("ordering as max_ordering").first();
        const nextOrdering = Number((last?.$extras as { max_ordering?: number | null } | undefined)?.max_ordering ?? -1) + 1;

        const created = await ShippingZoneMethod.create({
            zoneId: Number(zone.id),
            methodId: Number(method.id),
            titleOverride: emptyToNull(payload.title_override),
            enabled: payload.enabled ?? true,
            ordering: nextOrdering,
            settings,
        });
        await created.refresh();
        await created.load("method", (q) => q.preload("translations"));
        await recordAudit({
            ctx,
            action: "shipping_zone_methods.create",
            entityKind: "shipping_zone_method",
            entityId: Number(created.id),
            payload: { zone_id: Number(zone.id), method_id: Number(method.id) },
        });
        await CacheInvalidation.shippingZonesChanged(currentTenantId());
        ctx.response.status(201);
        return resource(ShippingZoneMethodTransformer.transform(created, ctx.i18n.locale).useVariant("forAdmin"));
    }

    /**
     * Partial update. Same-value PATCH is a no-op: unchanged fields leave the row clean, so nothing is
     * written and the rates cache survives — the enable switch can be flipped back without churn.
     */
    async update(ctx: HttpContext) {
        const row = await this.findInstance(ctx);
        const payload = await ctx.request.validateUsing(adminShippingZoneMethodUpdateValidator);
        if (payload.title_override !== undefined) {
            const next = emptyToNull(payload.title_override);
            if (next !== (row.titleOverride ?? null)) row.titleOverride = next;
        }
        if (payload.enabled !== undefined && payload.enabled !== row.enabled) row.enabled = payload.enabled;
        if (payload.ordering !== undefined && payload.ordering !== row.ordering) row.ordering = payload.ordering;
        const transitMin = payload.transit_min_days !== undefined ? payload.transit_min_days : (row.transitMinDays ?? null);
        const transitMax = payload.transit_max_days !== undefined ? payload.transit_max_days : (row.transitMaxDays ?? null);
        if (transitMin !== null && transitMax !== null && transitMin > transitMax) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.shipping.transit_range", {}, "The fastest transit time cannot exceed the slowest"),
                "shipping_zone_method.transit.range",
                { field: "transit_min_days" },
            );
        }
        if (transitMin !== (row.transitMinDays ?? null)) row.transitMinDays = transitMin;
        if (transitMax !== (row.transitMaxDays ?? null)) row.transitMaxDays = transitMax;
        if (payload.settings !== undefined) {
            const current = asObject(row.settings);
            const merged = this.mergeSettings(ctx, row.method.code, current, payload.settings);
            if (JSON.stringify(sortKeys(merged)) !== JSON.stringify(sortKeys(current))) row.settings = merged;
        }
        if (row.$isDirty) {
            const fields = Object.keys(row.$dirty);
            await row.save();
            await recordAudit({
                ctx,
                action: "shipping_zone_methods.update",
                entityKind: "shipping_zone_method",
                entityId: Number(row.id),
                payload: { zone_id: Number(row.zoneId), fields },
            });
            await CacheInvalidation.shippingZonesChanged(currentTenantId());
        }
        return resource(ShippingZoneMethodTransformer.transform(row, ctx.i18n.locale).useVariant("forAdmin"));
    }

    async destroy(ctx: HttpContext) {
        const row = await this.findInstance(ctx);
        await BudgetService.consumeTrash(ctx.mcp);
        await row.delete();
        await recordAudit({
            ctx,
            action: "shipping_zone_methods.delete",
            entityKind: "shipping_zone_method",
            entityId: Number(row.id),
            payload: { zone_id: Number(row.zoneId) },
        });
        await CacheInvalidation.shippingZonesChanged(currentTenantId());
        return ctx.response.status(204);
    }

    /**
     * Rewrites `ordering` to the position of each id in `ids`; ids must be exactly the zone's
     * instances. An unchanged order writes nothing, records no audit row and keeps the rates cache.
     */
    async reorder(ctx: HttpContext) {
        const zone = await this.findZone(ctx);
        const { ids } = await ctx.request.validateUsing(adminShippingZoneMethodReorderValidator);
        let result: ReorderResult<ShippingZoneMethod>;
        try {
            result = await reorderSiblings({
                model: ShippingZoneMethod,
                attribute: "ordering",
                ids,
                scope: (query) => query.where("zone_id", Number(zone.id)).preload("method", (q) => q.preload("translations")),
            });
        } catch (error) {
            if (!(error instanceof ReorderMismatchError)) throw error;
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.shipping.reorder_mismatch", {}, "Send every method of this zone exactly once"),
                "shipping_zone_method.reorder.mismatch",
                { field: "ids" },
            );
        }
        if (result.changed) {
            await recordAudit({
                ctx,
                action: "shipping_zone_methods.reorder",
                entityKind: "shipping_zone",
                entityId: zone.id,
                payload: { ids },
            });
            await CacheInvalidation.shippingZonesChanged(currentTenantId());
        }
        const { data } = await collection<unknown>(
            ShippingZoneMethodTransformer.transform(result.rows, ctx.i18n.locale).useVariant("forAdmin"),
        );
        return { data };
    }

    /**
     * Folds the incoming settings onto the stored blob (unknown stored keys survive). `free_shipping`
     * thresholds must be a multiple of the rate cache's subtotal bucket, or two carts in one bucket
     * could disagree on eligibility (see `SHIPPING_TOTAL_BUCKET_MINOR`).
     */
    private mergeSettings(
        ctx: HttpContext,
        methodCode: string,
        current: Record<string, unknown>,
        incoming: SettingsPayload,
    ): Record<string, unknown> {
        const merged: Record<string, unknown> = { ...current };
        if (incoming.cost !== undefined) merged.cost = incoming.cost;
        if (incoming.min_amount !== undefined) merged.min_amount = incoming.min_amount;
        if (incoming.taxable !== undefined) merged.taxable = incoming.taxable;
        const minAmount = readZoneMethodSettings(merged).min_amount;
        if (methodCode === "free_shipping" && minAmount !== null && minAmount % SHIPPING_TOTAL_BUCKET_MINOR !== 0) {
            throw new BusinessRuleException(
                ctx.i18n.t(
                    "messages.errors.shipping.min_amount_step",
                    { step: SHIPPING_TOTAL_BUCKET_MINOR },
                    "Free-shipping minimum must be a multiple of the rounding step",
                ),
                "shipping_zone_method.min_amount.step",
                { field: "settings.min_amount", step: SHIPPING_TOTAL_BUCKET_MINOR },
            );
        }
        return merged;
    }

    private async findZone(ctx: HttpContext): Promise<ShippingZone> {
        const id = Number(ctx.params.zone_id);
        const zone = Number.isSafeInteger(id) && id > 0 ? await ShippingZone.find(id) : null;
        if (!zone) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.shipping.zone_not_found", {}, "Shipping zone not found"),
            );
        }
        return zone;
    }

    private async findInstance(ctx: HttpContext): Promise<ShippingZoneMethod> {
        const zone = await this.findZone(ctx);
        const id = Number(ctx.params.id);
        const row =
            Number.isSafeInteger(id) && id > 0
                ? await ShippingZoneMethod.query()
                      .where("id", id)
                      .where("zone_id", Number(zone.id))
                      .preload("method", (q) => q.preload("translations"))
                      .first()
                : null;
        if (!row) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.shipping.zone_method_not_found", {}, "Shipping method not found in this zone"),
            );
        }
        return row;
    }
}

function emptyToNull(value: string | null | undefined): string | null {
    if (value === undefined || value === null) return null;
    return value.length > 0 ? value : null;
}

function asObject(raw: unknown): Record<string, unknown> {
    return raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
}

function sortKeys(value: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}
