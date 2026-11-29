import vine from "@vinejs/vine";

import { SHOP_SMS_DRIVERS } from "#services/messaging/sms_registry";

/**
 * PATCH body for `/api/v1/admin/settings/sms`. Every field is optional; only what changed is
 * written. `driver: null` disconnects the shop's own account (and forgets its API key). An
 * `api_key` equal to the read-side mask is "unchanged"; an empty string (`null` after the body
 * parser's empty-string conversion) clears it, as it clears `from_number` / `template_otp`.
 *
 * `template_otp` allows `:` and `,` for SMS.ir's `<templateId>:<NAME1>,<NAME2>` form.
 */
export const adminSmsSettingsUpdateValidator = vine.compile(
    vine.object({
        driver: vine.enum(SHOP_SMS_DRIVERS).nullable().optional(),
        api_key: vine.string().trim().maxLength(500).nullable().optional(),
        from_number: vine
            .string()
            .trim()
            .maxLength(32)
            .regex(/^(\+?[0-9]{3,31})?$/)
            .nullable()
            .optional(),
        template_otp: vine
            .string()
            .trim()
            .maxLength(120)
            .regex(/^[A-Za-z0-9_.:,-]*$/)
            .nullable()
            .optional(),
    }),
);

/** `POST /api/v1/admin/settings/sms/test` — the number the operator types. */
export const adminSmsTestValidator = vine.compile(
    vine.object({
        to: vine.string().trim().minLength(4).maxLength(32),
    }),
);
