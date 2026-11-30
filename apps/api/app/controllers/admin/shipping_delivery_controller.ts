import type { HttpContext } from "@adonisjs/core/http";

import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { deliverySlotClock } from "#services/delivery_slots/delivery_slot_service";
import { CARRIERS, type KnownCarrierCode } from "#services/shipping/carriers";
import { computeDeliveryEstimate } from "#services/shipping/delivery_estimate";
import { loadShopCalendar, saveShopCalendar } from "#services/shipping/shop_calendar";
import { currentTenantId } from "#services/tenant_context";
import { adminShippingCalendarValidator, adminShippingEstimatePreviewValidator } from "#validators/admin/shipping_validator";

/**
 * The admin's delivery-promise tools around shipping methods: the carrier catalog the method editor
 * picks from, the shop's dispatch calendar (working weekdays + holidays, shared by every carrier and
 * pickup method), and a preview of the estimate a shopper would see for unsaved method settings.
 */
export default class AdminShippingDeliveryController {
    /** `GET /admin/shipping-carriers` — every carrier a method can name, with its default title and transit. */
    async carriers() {
        const data = (Object.keys(CARRIERS) as KnownCarrierCode[]).map((code) => {
            const carrier = CARRIERS[code];
            return {
                code,
                name: { ...carrier.name },
                default_title: { ...carrier.title },
                kind: carrier.kind,
                transit_min_days: carrier.transit.min,
                transit_max_days: carrier.transit.max,
            };
        });
        return { data };
    }

    /** `GET /admin/shipping-calendar`. */
    async showCalendar() {
        const calendar = await loadShopCalendar();
        return { data: { working_days: calendar.workingDays, holidays: calendar.holidays } };
    }

    /**
     * `PUT /admin/shipping-calendar`. Same-value saves are a no-op (no settings write, no audit row,
     * cached rates kept), so a weekday toggled off and back on within the settle window costs nothing.
     */
    async updateCalendar(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminShippingCalendarValidator);
        const { calendar, changed } = await saveShopCalendar({ workingDays: payload.working_days, holidays: payload.holidays });
        if (changed) {
            await recordAudit({
                ctx,
                action: "shipping_calendar.update",
                entityKind: "settings",
                entityId: null,
                payload: { working_days: calendar.workingDays, holidays: calendar.holidays },
            });
            await CacheInvalidation.shippingZonesChanged(currentTenantId());
        }
        return { data: { working_days: calendar.workingDays, holidays: calendar.holidays } };
    }

    /**
     * `POST /admin/shipping-methods/estimate-preview` — what a shopper ordering right now would see
     * for these (possibly unsaved) settings, against the saved shop calendar.
     */
    async estimatePreview(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminShippingEstimatePreviewValidator);
        const estimate = computeDeliveryEstimate(
            {
                mode: payload.delivery_mode,
                handlingDays: payload.handling_days,
                dispatchCutoff: payload.dispatch_cutoff ?? null,
                transitMinDays: payload.transit_min_days ?? null,
                transitMaxDays: payload.transit_max_days ?? null,
            },
            await loadShopCalendar(),
            deliverySlotClock.now(),
        );
        return {
            data: {
                dispatch_date: estimate?.dispatchDate ?? null,
                estimated_delivery: estimate && estimate.from && estimate.to ? { from: estimate.from, to: estimate.to } : null,
            },
        };
    }
}
