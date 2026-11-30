import vine from "@vinejs/vine";

import { CARRIER_CODES, DELIVERY_MODES } from "#services/shipping/carriers";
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

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const businessDays = () => vine.number().withoutDecimals().min(0).max(60);

/** Checkout title + short description per locale; an empty description clears it. */
const methodTranslation = vine.object({
    locale: vine.enum(["fa", "en"] as const),
    title: vine.string().trim().minLength(1).maxLength(200),
    description: vine.string().trim().maxLength(500).nullable().optional(),
});

/**
 * Delivery fields shared by create + update: the mode (`scheduled` / `carrier` / `pickup`), who
 * delivers (`carrier_code`, `carrier_name` for `other`), handling time + dispatch cutoff, the default
 * transit range in business days, and the localized titles.
 */
const deliveryFields = {
    delivery_mode: vine.enum(DELIVERY_MODES).optional(),
    carrier_code: vine.enum(CARRIER_CODES).nullable().optional(),
    carrier_name: vine.string().trim().maxLength(100).nullable().optional(),
    handling_days: businessDays().optional(),
    dispatch_cutoff: vine.string().trim().regex(HH_MM).nullable().optional(),
    transit_min_days: businessDays().nullable().optional(),
    transit_max_days: businessDays().nullable().optional(),
    translations: vine.array(methodTranslation).maxLength(2).optional(),
};

/**
 * `POST /api/v1/admin/shipping-methods`. `code` and `title_default` are optional: the code is
 * derived from the carrier / mode (`tipax`, `courier`, `pickup`, …) and the default title from the
 * fa translation or the registry default.
 */
export const adminShippingMethodCreateValidator = vine.compile(
    vine.object({
        code: methodCode.clone().optional(),
        title_default: vine.string().trim().minLength(1).maxLength(200).optional(),
        description_default: vine.string().trim().maxLength(500).nullable().optional(),
        ...deliveryFields,
    }),
);

/** `PATCH /api/v1/admin/shipping-methods/:id` — `code` is immutable once zones reference it. */
export const adminShippingMethodUpdateValidator = vine.compile(
    vine.object({
        title_default: vine.string().trim().minLength(1).maxLength(200).optional(),
        description_default: vine.string().trim().maxLength(500).nullable().optional(),
        ...deliveryFields,
    }),
);

/** `POST /api/v1/admin/shipping-methods/estimate-preview` — an unsaved method's delivery rules. */
export const adminShippingEstimatePreviewValidator = vine.compile(
    vine.object({
        delivery_mode: vine.enum(DELIVERY_MODES),
        handling_days: businessDays(),
        dispatch_cutoff: vine.string().trim().regex(HH_MM).nullable().optional(),
        transit_min_days: businessDays().nullable().optional(),
        transit_max_days: businessDays().nullable().optional(),
    }),
);

/** `PUT /api/v1/admin/shipping-calendar` — the shop's dispatch weekdays and holidays. */
export const adminShippingCalendarValidator = vine.compile(
    vine.object({
        working_days: vine
            .array(vine.number().withoutDecimals().range([1, 7]))
            .minLength(1)
            .maxLength(7),
        holidays: vine
            .array(
                vine
                    .string()
                    .trim()
                    .regex(/^\d{4}-\d{2}-\d{2}$/),
            )
            .maxLength(366),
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

/** `PATCH /api/v1/admin/shipping-zones/:zone_id/methods/:id`. `transit_*` null = use the method's default. */
export const adminShippingZoneMethodUpdateValidator = vine.compile(
    vine.object({
        title_override: vine.string().trim().maxLength(200).nullable().optional(),
        transit_min_days: businessDays().nullable().optional(),
        transit_max_days: businessDays().nullable().optional(),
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
