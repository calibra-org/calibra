import { BaseTransformer } from "@adonisjs/core/transformers";

import type TaxRate from "#models/tax_rate";

/**
 * Owns `/api/v1/admin/tax-rates/*` response shape. `rate` leaves the numeric(7,4) string column as a
 * JSON number (percent). `region_code` is resolved from the preloaded `region` relation so the admin
 * can round-trip the same code it sends; it is null when the rate matches any region.
 */
export default class TaxRateTransformer extends BaseTransformer<TaxRate> {
    toObject() {
        return this.forAdmin();
    }

    forAdmin() {
        const r = this.resource;
        const region = (r as unknown as { region?: { code: string } | null }).region ?? null;
        return {
            id: Number(r.id),
            tax_class_id: Number(r.taxClassId),
            country: r.country ? r.country.trim() : null,
            region_id: r.regionId === null ? null : Number(r.regionId),
            region_code: region?.code ?? null,
            postcodes: r.postcodes && r.postcodes.length > 0 ? r.postcodes : null,
            cities: r.cities && r.cities.length > 0 ? r.cities : null,
            rate: r.rateAsNumber,
            label: r.label,
            priority: r.priority,
            compound: r.compound,
            applies_to_shipping: r.appliesToShipping,
            ordering: r.ordering,
            created_at: r.createdAt?.toISO() ?? null,
            updated_at: r.updatedAt?.toISO() ?? null,
        };
    }
}
