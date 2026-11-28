import { BaseTransformer } from "@adonisjs/core/transformers";

import type ShippingMethod from "#models/shipping_method";

function readCount(row: unknown, key: string): number | null {
    const extras = (row as { $extras?: Record<string, unknown> }).$extras;
    const value = extras?.[key];
    return value === undefined || value === null ? null : Number(value);
}

/** `/api/v1/admin/shipping-methods/*` — the tenant's carrier catalog. */
export default class ShippingMethodTransformer extends BaseTransformer<ShippingMethod> {
    toObject() {
        return this.forAdmin();
    }

    forAdmin() {
        const m = this.resource;
        return {
            id: Number(m.id),
            code: m.code,
            title_default: m.titleDefault,
            description_default: m.descriptionDefault ?? null,
            zone_count: readCount(m, "zone_count"),
            created_at: m.createdAt?.toISO() ?? null,
            updated_at: m.updatedAt?.toISO() ?? null,
        };
    }
}
