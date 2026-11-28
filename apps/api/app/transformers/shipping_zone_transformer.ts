import { BaseTransformer } from "@adonisjs/core/transformers";

import type ShippingZone from "#models/shipping_zone";
import type ShippingZoneLocation from "#models/shipping_zone_location";

function readCount(row: unknown, key: string): number | null {
    const extras = (row as { $extras?: Record<string, unknown> }).$extras;
    const value = extras?.[key];
    return value === undefined || value === null ? null : Number(value);
}

/** One location row on a zone. */
export function toLocation(l: ShippingZoneLocation) {
    return { id: Number(l.id), type: l.type, code: l.code };
}

/** `/api/v1/admin/shipping-zones/*` — a zone with its locations (preloaded) and method count. */
export default class ShippingZoneTransformer extends BaseTransformer<ShippingZone> {
    toObject() {
        return this.forAdmin();
    }

    forAdmin() {
        const z = this.resource;
        const locations = ((z as unknown as { locations?: ShippingZoneLocation[] }).locations ?? [])
            .slice()
            .sort((a, b) => Number(a.id) - Number(b.id))
            .map(toLocation);
        return {
            id: Number(z.id),
            name: z.name,
            is_fallback: z.isFallback,
            locations,
            method_count: readCount(z, "method_count"),
            created_at: z.createdAt?.toISO() ?? null,
            updated_at: z.updatedAt?.toISO() ?? null,
        };
    }
}
