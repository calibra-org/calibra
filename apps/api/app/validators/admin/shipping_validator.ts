import vine from "@vinejs/vine";

import { adminShippingMethodsView } from "#table_views/admin/shipping_methods";
import { adminShippingZonesView } from "#table_views/admin/shipping_zones";

/**
 * Validators for the admin shipping surface: the per-tenant method catalog (`shipping_methods`),
 * zones + their locations (`shipping_zones` / `shipping_zone_locations`), and the per-zone method
 * instances (`shipping_zone_methods`) the storefront's rate enumerator reads.
 */

export const adminShippingMethodListValidator = adminShippingMethodsView.compileStrict({ defaultLimit: 100, maxLimit: 500 });
export const adminShippingZoneListValidator = adminShippingZonesView.compileStrict({ defaultLimit: 100, maxLimit: 500 });

const methodCode = vine
    .string()
    .trim()
    .toLowerCase()
    .maxLength(64)
    .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/);

/** `POST /api/v1/admin/shipping-methods`. */
export const adminShippingMethodCreateValidator = vine.compile(
    vine.object({
        code: methodCode,
        title_default: vine.string().trim().minLength(1).maxLength(200),
        description_default: vine.string().trim().maxLength(500).nullable().optional(),
    }),
);

/** `PATCH /api/v1/admin/shipping-methods/:id` — `code` is immutable once zones reference it. */
export const adminShippingMethodUpdateValidator = vine.compile(
    vine.object({
        title_default: vine.string().trim().minLength(1).maxLength(200).optional(),
        description_default: vine.string().trim().maxLength(500).nullable().optional(),
    }),
);

/**
 * Zone locations. Only the types the rate matcher actually resolves are accepted — `country`
 * (ISO alpha-2), `state` (a `regions.code` such as `IR-23`) and `postcode` (exact match). The
 * `continent` type exists in the table constraint but the storefront never sends a continent, so a
 * continent location would silently never match.
 */
const location = vine.object({
    type: vine.enum(["country", "state", "postcode"] as const),
    code: vine.string().trim().minLength(1).maxLength(64),
});

/** `POST /api/v1/admin/shipping-zones`. */
export const adminShippingZoneCreateValidator = vine.compile(
    vine.object({
        name: vine.string().trim().minLength(1).maxLength(120),
        is_fallback: vine.boolean().optional(),
        locations: vine.array(location).maxLength(1000).optional(),
    }),
);

/** `PATCH /api/v1/admin/shipping-zones/:id` — `locations`, when present, replaces the whole set. */
export const adminShippingZoneUpdateValidator = vine.compile(
    vine.object({
        name: vine.string().trim().minLength(1).maxLength(120).optional(),
        is_fallback: vine.boolean().optional(),
        locations: vine.array(location).maxLength(1000).optional(),
    }),
);

/**
 * Per-zone method settings the rate enumerator reads: `cost` (minor units, every non-free method),
 * `min_amount` (minor units, `free_shipping` only) and `taxable`. Unknown keys are dropped.
 */
const zoneMethodSettings = vine.object({
    cost: vine.number().withoutDecimals().min(0).optional(),
    min_amount: vine.number().withoutDecimals().min(0).optional(),
    taxable: vine.boolean().optional(),
});

/** `POST /api/v1/admin/shipping-zones/:zone_id/methods`. */
export const adminShippingZoneMethodCreateValidator = vine.compile(
    vine.object({
        method_id: vine.number().withoutDecimals().min(1),
        title_override: vine.string().trim().maxLength(200).nullable().optional(),
        enabled: vine.boolean().optional(),
        settings: zoneMethodSettings.optional(),
    }),
);

/** `PATCH /api/v1/admin/shipping-zones/:zone_id/methods/:id`. */
export const adminShippingZoneMethodUpdateValidator = vine.compile(
    vine.object({
        title_override: vine.string().trim().maxLength(200).nullable().optional(),
        enabled: vine.boolean().optional(),
        ordering: vine.number().withoutDecimals().min(0).optional(),
        settings: zoneMethodSettings.optional(),
    }),
);

/** `POST /api/v1/admin/shipping-zones/:zone_id/methods/reorder` — every instance id, in display order. */
export const adminShippingZoneMethodReorderValidator = vine.compile(
    vine.object({
        ids: vine.array(vine.number().withoutDecimals().min(1)).minLength(1).maxLength(200).distinct(),
    }),
);
