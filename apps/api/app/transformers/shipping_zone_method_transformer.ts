import { BaseTransformer } from "@adonisjs/core/transformers";

import type ShippingMethod from "#models/shipping_method";
import type ShippingZoneMethod from "#models/shipping_zone_method";

function asRecord(raw: unknown): Record<string, unknown> {
    if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
        } catch {
            return {};
        }
    }
    return {};
}

function toInt(value: unknown): number | null {
    const n = typeof value === "string" ? Number.parseFloat(value) : value;
    return typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : null;
}

/**
 * Normalised view of a zone-method `settings` blob, mirroring how `shipping_rate_service` reads it:
 * `cost` / `min_amount` in minor units (null when unset → treated as 0), `taxable` defaulting to true.
 */
export function readZoneMethodSettings(raw: unknown): { cost: number | null; min_amount: number | null; taxable: boolean } {
    const settings = asRecord(raw);
    return {
        cost: toInt(settings.cost),
        min_amount: toInt(settings.min_amount),
        taxable: settings.taxable === undefined ? true : Boolean(settings.taxable),
    };
}

/**
 * `/api/v1/admin/shipping-zones/:zone_id/methods/*` — a method instance inside a zone. `title` is the
 * checkout-visible title (`title_override` falling back to the method's default), matching the
 * storefront rate enumerator.
 */
export default class ShippingZoneMethodTransformer extends BaseTransformer<ShippingZoneMethod> {
    toObject() {
        return this.forAdmin();
    }

    forAdmin() {
        const zm = this.resource;
        const method = (zm as unknown as { method?: ShippingMethod }).method;
        return {
            id: Number(zm.id),
            zone_id: Number(zm.zoneId),
            method_id: Number(zm.methodId),
            method_code: method?.code ?? "",
            title: zm.titleOverride ?? method?.titleDefault ?? "",
            title_override: zm.titleOverride ?? null,
            enabled: zm.enabled,
            ordering: zm.ordering,
            settings: readZoneMethodSettings(zm.settings),
            created_at: zm.createdAt?.toISO() ?? null,
            updated_at: zm.updatedAt?.toISO() ?? null,
        };
    }
}
