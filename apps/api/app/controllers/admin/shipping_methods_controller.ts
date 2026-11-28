import type { HttpContext } from "@adonisjs/core/http";

import { ResourceConflictException, ResourceNotFoundException } from "#exceptions/domain_exceptions";
import ShippingMethod from "#models/shipping_method";
import ShippingZoneMethod from "#models/shipping_zone_method";
import { CacheInvalidation } from "#services/cache_invalidation";
import { currentTenantId } from "#services/tenant_context";
import { adminShippingMethodsView } from "#table_views/admin/shipping_methods";
import { collection, resource } from "#transformers/api_envelope";
import ShippingMethodTransformer from "#transformers/shipping_method_transformer";
import {
    adminShippingMethodCreateValidator,
    adminShippingMethodListValidator,
    adminShippingMethodUpdateValidator,
} from "#validators/admin/shipping_validator";

/**
 * Admin CRUD over the tenant's shipping-method catalog. A method is a named carrier/option; where it
 * is offered, at what cost, is configured per zone (`shipping_zone_methods`). The `code` is the
 * stable key the rate enumerator branches on — `free_shipping` is priced by its zone `min_amount`,
 * every other code by its zone `cost` — so it is fixed at creation. Writes invalidate the cached
 * storefront rates (`shipping:zones`) because titles flow into them.
 */
export default class AdminShippingMethodsController {
    async index(ctx: HttpContext) {
        const parsed = await adminShippingMethodListValidator.validate(ctx.request.qs());
        const builder = ShippingMethod.query().withCount("instances", (q) => q.as("zone_count"));
        const { data: rows, meta } = await adminShippingMethodsView.run<ShippingMethod>(builder, parsed);
        const { data } = await collection<unknown>(ShippingMethodTransformer.transform(rows).useVariant("forAdmin"));
        return { data, meta };
    }

    async show(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        return resource(ShippingMethodTransformer.transform(row).useVariant("forAdmin"));
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminShippingMethodCreateValidator);
        if (await ShippingMethod.findBy("code", payload.code)) {
            throw new ResourceConflictException(
                ctx.i18n.t("messages.errors.shipping.method_code_taken", {}, "Shipping method code already in use"),
                { field: "code" },
            );
        }
        const created = await ShippingMethod.create({
            code: payload.code,
            titleDefault: payload.title_default,
            descriptionDefault: payload.description_default ?? null,
        });
        await created.refresh();
        await CacheInvalidation.shippingZonesChanged(currentTenantId());
        ctx.response.status(201);
        return resource(ShippingMethodTransformer.transform(created).useVariant("forAdmin"));
    }

    /** Partial update; a PATCH that changes nothing writes nothing and invalidates nothing. */
    async update(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        const payload = await ctx.request.validateUsing(adminShippingMethodUpdateValidator);
        if (payload.title_default !== undefined) row.titleDefault = payload.title_default;
        if (payload.description_default !== undefined) row.descriptionDefault = payload.description_default;
        if (row.$isDirty) {
            await row.save();
            await CacheInvalidation.shippingZonesChanged(currentTenantId());
        }
        return resource(ShippingMethodTransformer.transform(row).useVariant("forAdmin"));
    }

    /** Refused with 409 while any zone still offers the method (`ON DELETE RESTRICT`). */
    async destroy(ctx: HttpContext) {
        const row = await this.findOrFail(ctx);
        const inUse = await ShippingZoneMethod.query().where("method_id", Number(row.id)).first();
        if (inUse) {
            throw new ResourceConflictException(
                ctx.i18n.t("messages.errors.shipping.method_in_use", {}, "Remove this method from every zone first"),
                { rule: "shipping_method.in_use" },
            );
        }
        await row.delete();
        await CacheInvalidation.shippingZonesChanged(currentTenantId());
        return ctx.response.status(204);
    }

    private async findOrFail(ctx: HttpContext): Promise<ShippingMethod> {
        const id = Number(ctx.params.id);
        const row =
            Number.isSafeInteger(id) && id > 0
                ? await ShippingMethod.query()
                      .where("id", id)
                      .withCount("instances", (q) => q.as("zone_count"))
                      .first()
                : null;
        if (!row) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.shipping.method_not_found", {}, "Shipping method not found"),
            );
        }
        return row;
    }
}
