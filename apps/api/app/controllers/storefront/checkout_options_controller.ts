import type { HttpContext } from "@adonisjs/core/http";

import PaymentGateway from "#models/payment_gateway";
import Region from "#models/region";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { currentTenantId } from "#services/tenant_context";
import { toStorefrontPaymentMethod, toStorefrontRegion } from "#transformers/storefront_checkout_transformer";

/**
 * Public lookups a storefront checkout needs before it can place an order: the regions (provinces)
 * an address can point at, and the payment methods the shop has switched on. Both are read-only and
 * unauthenticated — a guest fills in the same checkout form as a signed-in shopper.
 */
export default class CheckoutOptionsController {
    /**
     * `GET /api/v1/storefront/regions?country=IR`. Top-level regions of one country (Iran's 31
     * ostans by default), names resolved from `Accept-Language`, ordered by the seeded `ordering`
     * then name. The id is what `region_id` expects on cart, checkout and address payloads.
     */
    async regions(ctx: HttpContext) {
        const country = String(ctx.request.input("country", "IR")).trim().toUpperCase().slice(0, 2);
        const locale = ctx.i18n.locale;
        const rows = await Region.query()
            .where("country_code", country)
            .whereNull("parent_id")
            .preload("translations")
            .orderBy("ordering", "asc")
            .orderBy("code", "asc");
        const data = rows.map((row) => toStorefrontRegion(row, locale));
        data.sort((a, b) => a.name.localeCompare(b.name, locale));
        return { data };
    }

    /**
     * `GET /api/v1/storefront/payment-methods`. Enabled gateways whose adapter is implemented
     * (`live`), in the shop's configured order. Stub providers and gateways whose code no adapter
     * serves are left out, as are dev-only providers in production (the registry never loads them
     * there). The `id` is what `PUT /checkout` expects as `payment_gateway_id`.
     */
    async paymentMethods(ctx: HttpContext) {
        const locale = ctx.i18n.locale;
        /** Scope explicitly (not only via RLS): a BYPASSRLS connection would otherwise list every shop's gateways. */
        const gateways = await PaymentGateway.query()
            .where("tenant_id", String(currentTenantId()))
            .where("enabled", true)
            .orderBy("ordering", "asc")
            .orderBy("id", "asc");
        const data = gateways
            .filter((gateway) => paymentAdapterRegistry.has(gateway.code))
            .filter((gateway) => paymentAdapterRegistry.implementationStatus(gateway.code) === "live")
            .map((gateway) => toStorefrontPaymentMethod(gateway, paymentAdapterRegistry.get(gateway.code), locale));
        return { data };
    }
}
