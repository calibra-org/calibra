import { BaseTransformer } from "@adonisjs/core/transformers";

import type ShippingMethod from "#models/shipping_method";
import type ShippingMethodTranslation from "#models/shipping_method_translation";
import { carrierDisplayName, type DeliveryMode, defaultMethodTitle, isDeliveryMode } from "#services/shipping/carriers";
import { legacyTitle } from "#services/shipping_rate_service";

function readCount(row: unknown, key: string): number | null {
    const extras = (row as { $extras?: Record<string, unknown> }).$extras;
    const value = extras?.[key];
    return value === undefined || value === null ? null : Number(value);
}

/** The method's checkout title in `locale` — its translation, the fa one, the registry default — never a raw code. */
export function methodTitle(method: ShippingMethod, locale: string): string {
    const translations = ((method as unknown as { translations?: ShippingMethodTranslation[] }).translations ?? []).filter(
        (row) => row.title?.trim(),
    );
    const own = translations.find((row) => row.locale === locale) ?? translations.find((row) => row.locale === "fa");
    if (own) return own.title;
    const fallback = defaultMethodTitle({
        code: method.code,
        mode: modeOf(method),
        carrierCode: method.carrierCode ?? null,
        carrierName: method.carrierName ?? null,
    });
    return locale === "en" ? fallback.en : (legacyTitle(method.titleDefault) ?? fallback.fa);
}

export function modeOf(method: ShippingMethod): DeliveryMode {
    return isDeliveryMode(method.deliveryMode) ? method.deliveryMode : "carrier";
}

/** `/api/v1/admin/shipping-methods/*` — the tenant's delivery options with their delivery rules and titles. */
export default class ShippingMethodTransformer extends BaseTransformer<ShippingMethod> {
    constructor(
        resource: ShippingMethod,
        protected locale: string = "fa",
    ) {
        super(resource);
    }

    toObject() {
        return this.forAdmin();
    }

    forAdmin() {
        const m = this.resource;
        const translations = (m as unknown as { translations?: ShippingMethodTranslation[] }).translations ?? [];
        return {
            id: Number(m.id),
            code: m.code,
            title: methodTitle(m, this.locale),
            title_default: m.titleDefault,
            description_default: m.descriptionDefault ?? null,
            delivery_mode: modeOf(m),
            carrier_code: m.carrierCode ?? null,
            carrier_name: m.carrierName ?? null,
            carrier_display_name: carrierDisplayName(m.carrierCode ?? null, m.carrierName ?? null, this.locale),
            handling_days: Number(m.handlingDays ?? 0),
            dispatch_cutoff: m.dispatchCutoff ?? null,
            transit_min_days: m.transitMinDays ?? null,
            transit_max_days: m.transitMaxDays ?? null,
            translations: [...translations]
                .sort((a, b) => a.locale.localeCompare(b.locale))
                .map((row) => ({ locale: row.locale, title: row.title, description: row.description ?? null })),
            zone_count: readCount(m, "zone_count"),
            created_at: m.createdAt?.toISO() ?? null,
            updated_at: m.updatedAt?.toISO() ?? null,
        };
    }
}
