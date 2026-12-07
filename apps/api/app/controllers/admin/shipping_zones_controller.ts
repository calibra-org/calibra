import type { HttpContext } from "@adonisjs/core/http";

import { BusinessRuleException, ResourceConflictException, ResourceNotFoundException } from "#exceptions/domain_exceptions";
import Region from "#models/region";
import ShippingZone from "#models/shipping_zone";
import ShippingZoneLocation from "#models/shipping_zone_location";
import ShippingZoneMethod from "#models/shipping_zone_method";
import { recordAudit } from "#services/admin_audit_log_service";
import { BudgetService } from "#services/ai/budget_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { currentTenantId } from "#services/tenant_context";
import { adminShippingZonesView } from "#table_views/admin/shipping_zones";
import { collection, resource } from "#transformers/api_envelope";
import ShippingZoneTransformer from "#transformers/shipping_zone_transformer";
import {
    adminShippingZoneCreateValidator,
    adminShippingZoneListValidator,
    adminShippingZoneUpdateValidator,
} from "#validators/admin/shipping_validator";

type LocationInput = { type: "country" | "state" | "postcode"; code: string };

/**
 * Admin CRUD over shipping zones and their locations — the rows `matchShippingZone` resolves a
 * checkout address against (most specific location wins: postcode > state > country; ties go to the
 * lowest zone id; no match falls through to the single fallback zone). Locations are written as a
 * whole set. At most one zone is the fallback: promoting a zone demotes the previous one, and the
 * current fallback can't be deleted or demoted directly, so checkout always has somewhere to land.
 * Every effective write invalidates the cached storefront rates (`shipping:zones`).
 */
export default class AdminShippingZonesController {
    async index(ctx: HttpContext) {
        const parsed = await adminShippingZoneListValidator.validate(ctx.request.qs());
        const builder = ShippingZone.query()
            .preload("locations")
            .withCount("methods", (q) => q.as("method_count"));
        const { data: rows, meta } = await adminShippingZonesView.run<ShippingZone>(builder, parsed);
        const { data } = await collection<unknown>(ShippingZoneTransformer.transform(rows).useVariant("forAdmin"));
        return { data, meta };
    }

    async show(ctx: HttpContext) {
        const zone = await this.findOrFail(ctx);
        return resource(ShippingZoneTransformer.transform(zone).useVariant("forAdmin"));
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminShippingZoneCreateValidator);
        const locations = await this.normaliseLocations(ctx, payload.locations ?? []);
        if (payload.is_fallback === true) await this.demoteFallback(null);
        const zone = await ShippingZone.create({ name: payload.name, isFallback: payload.is_fallback ?? false });
        for (const location of locations) {
            await ShippingZoneLocation.create({ zoneId: Number(zone.id), type: location.type, code: location.code });
        }
        await recordAudit({
            ctx,
            action: "shipping_zones.create",
            entityKind: "shipping_zone",
            entityId: Number(zone.id),
            payload: { fields: Object.keys(payload) },
        });
        await CacheInvalidation.shippingZonesChanged(currentTenantId());
        ctx.response.status(201);
        const fresh = await this.load(Number(zone.id));
        return resource(ShippingZoneTransformer.transform(fresh!).useVariant("forAdmin"));
    }

    /**
     * Partial update. `locations`, when present, replaces the set — but an identical set (in any order)
     * writes nothing, and a PATCH that changes no field is a full no-op.
     */
    async update(ctx: HttpContext) {
        const zone = await this.findOrFail(ctx);
        const payload = await ctx.request.validateUsing(adminShippingZoneUpdateValidator);
        let changed = false;

        if (payload.name !== undefined && payload.name !== zone.name) zone.name = payload.name;
        if (payload.is_fallback !== undefined && payload.is_fallback !== zone.isFallback) {
            if (!payload.is_fallback) {
                throw new BusinessRuleException(
                    ctx.i18n.t("messages.errors.shipping.fallback_required", {}, "Make another zone the fallback first"),
                    "shipping_zone.fallback.required",
                    { field: "is_fallback" },
                );
            }
            await this.demoteFallback(Number(zone.id));
            zone.isFallback = true;
        }
        if (zone.$isDirty) {
            await zone.save();
            changed = true;
        }

        if (payload.locations !== undefined) {
            const next = await this.normaliseLocations(ctx, payload.locations);
            const current = zone.locations.map((l) => ({ type: l.type as LocationInput["type"], code: l.code }));
            if (locationKey(next) !== locationKey(current)) {
                await ShippingZoneLocation.query().where("zone_id", Number(zone.id)).delete();
                for (const location of next) {
                    await ShippingZoneLocation.create({ zoneId: Number(zone.id), type: location.type, code: location.code });
                }
                changed = true;
            }
        }

        if (changed) {
            await recordAudit({
                ctx,
                action: "shipping_zones.update",
                entityKind: "shipping_zone",
                entityId: Number(zone.id),
                payload: { fields: Object.keys(payload) },
            });
            await CacheInvalidation.shippingZonesChanged(currentTenantId());
        }
        const fresh = await this.load(Number(zone.id));
        return resource(ShippingZoneTransformer.transform(fresh!).useVariant("forAdmin"));
    }

    /**
     * Deletes the zone with its locations and method instances (carts / orders referencing an
     * instance keep working — their FKs are `SET NULL` and orders hold a snapshot).
     */
    async destroy(ctx: HttpContext) {
        const zone = await this.findOrFail(ctx);
        await BudgetService.consumeTrash(ctx.mcp);
        if (zone.isFallback) {
            throw new ResourceConflictException(
                ctx.i18n.t("messages.errors.shipping.fallback_delete", {}, "The fallback zone can't be deleted"),
                { rule: "shipping_zone.fallback.delete" },
            );
        }
        await ShippingZoneLocation.query().where("zone_id", Number(zone.id)).delete();
        await ShippingZoneMethod.query().where("zone_id", Number(zone.id)).delete();
        await zone.delete();
        await recordAudit({ ctx, action: "shipping_zones.delete", entityKind: "shipping_zone", entityId: Number(zone.id) });
        await CacheInvalidation.shippingZonesChanged(currentTenantId());
        return ctx.response.status(204);
    }

    private load(id: number) {
        return ShippingZone.query()
            .where("id", id)
            .preload("locations")
            .withCount("methods", (q) => q.as("method_count"))
            .first();
    }

    private async findOrFail(ctx: HttpContext): Promise<ShippingZone> {
        const id = Number(ctx.params.id);
        const zone = Number.isSafeInteger(id) && id > 0 ? await this.load(id) : null;
        if (!zone) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.shipping.zone_not_found", {}, "Shipping zone not found"),
            );
        }
        return zone;
    }

    /** Clears the fallback flag on every other zone (the partial unique index allows only one). */
    private async demoteFallback(exceptId: number | null): Promise<void> {
        const query = ShippingZone.query().where("is_fallback", true);
        if (exceptId !== null) query.whereNot("id", exceptId);
        for (const zone of await query) {
            zone.isFallback = false;
            await zone.save();
        }
    }

    /**
     * Canonicalises codes the way the matcher compares them — countries upper-case (`IR`), states as
     * an existing `regions.code`, postcodes verbatim — and drops duplicates.
     */
    private async normaliseLocations(ctx: HttpContext, input: LocationInput[]): Promise<LocationInput[]> {
        const seen = new Set<string>();
        const out: LocationInput[] = [];
        for (const raw of input) {
            const code = raw.type === "postcode" ? raw.code.trim() : raw.code.trim().toUpperCase();
            if (raw.type === "country" && !/^[A-Z]{2}$/.test(code)) {
                throw new BusinessRuleException(
                    ctx.i18n.t("messages.errors.shipping.location_invalid", { code }, "Invalid location"),
                    "shipping_zone.location.invalid",
                    { field: "locations", code },
                );
            }
            if (raw.type === "postcode" && code.length > 20) {
                throw new BusinessRuleException(
                    ctx.i18n.t("messages.errors.shipping.location_invalid", { code }, "Invalid location"),
                    "shipping_zone.location.invalid",
                    { field: "locations", code },
                );
            }
            const key = `${raw.type}:${code}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ type: raw.type, code });
        }
        const stateCodes = out.filter((l) => l.type === "state").map((l) => l.code);
        if (stateCodes.length > 0) {
            const known = new Set((await Region.query().whereIn("code", stateCodes).select("code")).map((r) => r.code));
            const unknown = stateCodes.find((code) => !known.has(code));
            if (unknown !== undefined) {
                throw new BusinessRuleException(
                    ctx.i18n.t("messages.errors.shipping.location_invalid", { code: unknown }, "Invalid location"),
                    "shipping_zone.location.invalid",
                    { field: "locations", code: unknown },
                );
            }
        }
        return out;
    }
}

function locationKey(locations: LocationInput[]): string {
    return locations
        .map((l) => `${l.type}:${l.code}`)
        .sort()
        .join("|");
}
