import vine from "@vinejs/vine";

/**
 * Iran-extension payload shape, declared once and reused on create + update. The schema only
 * checks formats; the checksum check for `national_id` runs inside the country-rules service so
 * the validator stays country-agnostic.
 */
const iranExtensionShape = vine.object({
    national_id: vine
        .string()
        .trim()
        .fixedLength(10)
        .regex(/^\d{10}$/)
        .optional()
        .nullable(),
    corporate_national_id: vine
        .string()
        .trim()
        .fixedLength(11)
        .regex(/^\d{11}$/)
        .optional()
        .nullable(),
    economic_code: vine
        .string()
        .trim()
        .regex(/^\d{12}$/)
        .optional()
        .nullable(),
    legal_company_name_fa: vine.string().trim().maxLength(200).optional().nullable(),
    vat_taxpayer_status: vine.string().trim().maxLength(20).optional().nullable(),
});

/** `home` / `work` / `other` — the address card's label chip; `label` carries the name for `other`. */
export const ADDRESS_LABEL_KINDS = ["home", "work", "other"] as const;

/**
 * Fields shared by create and update. The recipient (`first_name` / `last_name` / `phone`) may be
 * someone other than the account owner; left out on create, it defaults to the owner.
 * `recipient_is_self: true` makes the shopper the recipient: name + phone come from their profile
 * (a supplied name only fills a profile that has none yet, and is saved to it). `city_id`
 * is a city `regions` row under `region_id` (its name fills `city` when `city` is omitted).
 * `latitude` / `longitude` are stored for a future map picker and not read by anything yet.
 */
const commonFields = {
    label_kind: vine.enum(ADDRESS_LABEL_KINDS).optional().nullable(),
    label: vine.string().trim().maxLength(80).optional().nullable(),
    company: vine.string().trim().maxLength(200).optional().nullable(),
    address_line_2: vine.string().trim().maxLength(255).optional().nullable(),
    region_id: vine.number().positive().optional().nullable(),
    region_text: vine.string().trim().maxLength(200).optional().nullable(),
    city_id: vine.number().positive().optional().nullable(),
    postcode: vine.string().trim().maxLength(20).optional().nullable(),
    plaque: vine.string().trim().maxLength(20).optional().nullable(),
    unit: vine.string().trim().maxLength(20).optional().nullable(),
    phone: vine.string().trim().minLength(4).maxLength(32).optional().nullable(),
    latitude: vine.number().min(-90).max(90).optional().nullable(),
    longitude: vine.number().min(-180).max(180).optional().nullable(),
    is_default: vine.boolean().optional(),
    recipient_is_self: vine.boolean().optional(),
    iran_extension: iranExtensionShape.optional().nullable(),
};

/**
 * Schema-level checks only. The country-aware `requiredFields`, postcode pattern, region/extension
 * rules are applied as a second pass (`validateAddressForCountry`, called from the controller) —
 * that pass uses the `country_address_rules` registry and is the single place country-specific
 * logic lives. `kind` defaults to `shipping` (the storefront address book).
 */
export const addressCreateValidator = vine.compile(
    vine.object({
        ...commonFields,
        kind: vine.enum(["billing", "shipping", "both"]).optional(),
        first_name: vine.string().trim().maxLength(80).optional().nullable(),
        last_name: vine.string().trim().maxLength(80).optional().nullable(),
        address_line_1: vine.string().trim().minLength(1).maxLength(255),
        city: vine.string().trim().maxLength(120).optional().nullable(),
        country: vine.string().trim().fixedLength(2),
    }),
);

/**
 * PATCH variant — every commerce field is optional, but `country` stays required so we know which
 * country's rules to apply on the update. Kind cannot be patched (would break the partial unique
 * default-per-kind index in unexpected ways); delete and recreate to change kind.
 */
export const addressUpdateValidator = vine.compile(
    vine.object({
        ...commonFields,
        first_name: vine.string().trim().minLength(1).maxLength(80).optional(),
        last_name: vine.string().trim().minLength(1).maxLength(80).optional(),
        address_line_1: vine.string().trim().minLength(1).maxLength(255).optional(),
        city: vine.string().trim().minLength(1).maxLength(120).optional(),
        country: vine.string().trim().fixedLength(2),
    }),
);

export type AddressPayload = Awaited<ReturnType<typeof addressCreateValidator.validate>>;
export type AddressUpdatePayload = Awaited<ReturnType<typeof addressUpdateValidator.validate>>;
