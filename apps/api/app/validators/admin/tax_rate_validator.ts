import vine from "@vinejs/vine";

import { adminTaxRatesView } from "#table_views/admin/tax_rates";

/** `GET /api/v1/admin/tax-rates` — TableView grammar; 500-row cap so the screen loads the whole stack. */
export const adminTaxRateListValidator = adminTaxRatesView.compileStrict({ defaultLimit: 100, maxLimit: 500 });

/**
 * Shared field rules. `rate` is a percentage (numeric(7,4) column) capped at 100; `country` is an
 * ISO-3166 alpha-2 code or null for "any country"; `region_code` is a `regions.code` (e.g. `IR-23`)
 * the controller resolves to `region_id`, or null for "any region". Postcode / city lists are
 * stored as Postgres `text[]` — an empty list is normalised to null ("match any").
 */
const fields = {
    tax_class_id: vine.number().withoutDecimals().min(1),
    country: vine
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{2}$/)
        .nullable(),
    region_code: vine.string().trim().maxLength(16).nullable(),
    postcodes: vine.array(vine.string().trim().minLength(1).maxLength(20)).maxLength(500).nullable(),
    cities: vine.array(vine.string().trim().minLength(1).maxLength(120)).maxLength(500).nullable(),
    rate: vine.number().min(0).max(100).decimal([0, 4]),
    label: vine.string().trim().minLength(1).maxLength(200),
    priority: vine.number().withoutDecimals().min(1).max(32767),
    compound: vine.boolean(),
    applies_to_shipping: vine.boolean(),
    ordering: vine.number().withoutDecimals().min(0).max(2147483647),
};

/** `POST /api/v1/admin/tax-rates`. */
export const adminTaxRateCreateValidator = vine.compile(
    vine.object({
        tax_class_id: fields.tax_class_id,
        country: fields.country.optional(),
        region_code: fields.region_code.optional(),
        postcodes: fields.postcodes.optional(),
        cities: fields.cities.optional(),
        rate: fields.rate,
        label: fields.label,
        priority: fields.priority.optional(),
        compound: fields.compound.optional(),
        applies_to_shipping: fields.applies_to_shipping.optional(),
        ordering: fields.ordering.optional(),
    }),
);

/** `PATCH /api/v1/admin/tax-rates/:id` — every field optional; omitted keys are left alone. */
export const adminTaxRateUpdateValidator = vine.compile(
    vine.object({
        tax_class_id: fields.tax_class_id.optional(),
        country: fields.country.optional(),
        region_code: fields.region_code.optional(),
        postcodes: fields.postcodes.optional(),
        cities: fields.cities.optional(),
        rate: fields.rate.optional(),
        label: fields.label.optional(),
        priority: fields.priority.optional(),
        compound: fields.compound.optional(),
        applies_to_shipping: fields.applies_to_shipping.optional(),
        ordering: fields.ordering.optional(),
    }),
);
