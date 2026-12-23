import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import PaymentGateway from "#models/payment_gateway";
import Region from "#models/region";
import { readCheckoutSettings } from "#services/checkout_settings";
import type { SlotDayView } from "#services/delivery_slots/calendar";
import { deliverySlotClock, deliverySlotService } from "#services/delivery_slots/delivery_slot_service";
import { cityNameCollator } from "#services/iran_city_names";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { loadShopCalendar } from "#services/shipping/shop_calendar";
import { enumerateShippingRates, presentRate } from "#services/shipping_rate_service";
import { currentTenantId } from "#services/tenant_context";
import {
    toShippingEstimateRate,
    toStorefrontPaymentMethod,
    toStorefrontRegion,
} from "#transformers/storefront_checkout_transformer";

const shippingEstimateValidator = vine.compile(
    vine.object({
        region_id: vine.number().positive(),
        postcode: vine.string().trim().maxLength(20).optional(),
        amount: vine.number().withoutDecimals().min(0).optional(),
    }),
);

/** The first bookable (day, window) of a calendar, or `null`. */
function earliestSlot(days: SlotDayView[]) {
    for (const day of days) {
        const window = day.windows.find((entry) => entry.available);
        if (window) return { date: day.date, startsAt: window.startsAt, endsAt: window.endsAt };
    }
    return null;
}

/** A province's cities as the storefront lists them: the capital (`ordering = 0`) first, then by name. */
function sortCities(rows: Region[], locale: string) {
    return rows
        .map((row) => ({ capital: row.ordering === 0, region: toStorefrontRegion(row, locale) }))
        .sort((a, b) => {
            if (a.capital !== b.capital) return a.capital ? -1 : 1;
            return cityNameCollator.compare(a.region.name, b.region.name);
        })
        .map((entry) => entry.region);
}

/**
 * Public lookups a storefront checkout needs before it can place an order: the regions (provinces)
 * an address can point at, and the payment methods the shop has switched on. Both are read-only and
 * unauthenticated — a guest fills in the same checkout form as a signed-in shopper.
 */
export default class CheckoutOptionsController {
    /**
     * `GET /api/v1/storefront/checkout-settings`. The shop's checkout rules a storefront renders
     * from: whether a guest buyer verifies their mobile inside checkout and gets an account with
     * the purchase (`guest_auto_account`).
     */
    async settings() {
        const settings = await readCheckoutSettings();
        return { data: { guest_auto_account: settings.guestAutoAccount } };
    }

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
     * `GET /api/v1/storefront/regions/:id/cities`. The cities of one province (seeded from the
     * bundled Iran cities dataset), names in the request's language with Persian as fallback: the
     * province capital first (seeded with `ordering = 0`), then the rest in Persian collation (most
     * names are Persian even in English, where no English name is known). The id is what an
     * address's `city_id` expects. An unknown province (or a city id) answers an empty list.
     */
    async cities(ctx: HttpContext) {
        const provinceId = Number(ctx.params.id);
        const locale = ctx.i18n.locale;
        if (!Number.isSafeInteger(provinceId) || provinceId <= 0) return { data: [] };
        const rows = await Region.query().where("parent_id", provinceId).preload("translations");
        return { data: sortCities(rows, locale) };
    }

    /**
     * `GET /api/v1/storefront/regions/cities`. Every city of Iran in one compact list (id, name and
     * its province's id), so a picker can find a city by name without asking for its province first.
     * Within a province the order is that of {@link cities}: the capital, then Persian collation.
     */
    async allCities(ctx: HttpContext) {
        const locale = ctx.i18n.locale;
        const provinces = await Region.query()
            .where("country_code", "IR")
            .whereNull("parent_id")
            .preload("children", (query) => query.preload("translations"))
            .orderBy("id", "asc");
        return {
            data: provinces.flatMap((province) =>
                sortCities(province.children, locale).map((city) => ({
                    id: city.id,
                    region_id: Number(province.id),
                    name: city.name,
                })),
            ),
        };
    }

    /**
     * `GET /api/v1/storefront/shipping-estimate?region_id=&postcode=&amount=`. What delivery to a
     * province costs, for the header's deliver-to picker and the product page ("ارسال به … از …"):
     * the shipping zone's methods with their price for an order of `amount` (minor units, default 0
     * — so a free-shipping threshold only shows once the amount reaches it) and, for methods with
     * delivery time slots, the earliest bookable slot. `available: false` when no zone serves the
     * province. Each rate carries its localized title, carrier and — for carrier / pickup methods —
     * the dispatch day + estimated delivery range. Rates come from the cached rate enumerator; slot
     * availability and the estimates are computed live.
     */
    async shippingEstimate(ctx: HttpContext) {
        const query = await ctx.request.validateUsing(shippingEstimateValidator, { data: ctx.request.qs() });
        const postcode = query.postcode ? query.postcode.replace(/\D+/g, "") : null;
        const rates = await enumerateShippingRates(
            { country: "IR", regionId: query.region_id, postcode: postcode || null },
            query.amount ?? 0,
        );
        const estimates = [];
        const calendar = rates.length > 0 ? await loadShopCalendar() : { workingDays: [], holidays: [] };
        const now = deliverySlotClock.now();
        for (const rate of rates) {
            const slots = rate.deliveryMode === "scheduled" ? await deliverySlotService.loadMethodSlots(rate.methodId) : null;
            const days = slots ? await deliverySlotService.calendar(slots, now) : [];
            estimates.push(
                toShippingEstimateRate(
                    rate,
                    presentRate(rate, ctx.i18n.locale, calendar, now),
                    slots !== null,
                    earliestSlot(days),
                ),
            );
        }
        const costs = rates.map((rate) => rate.cost);
        return {
            data: {
                region_id: query.region_id,
                available: rates.length > 0,
                min_cost: costs.length > 0 ? Math.min(...costs) : null,
                rates: estimates,
            },
        };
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
