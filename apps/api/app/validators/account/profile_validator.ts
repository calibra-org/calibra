import vine from "@vinejs/vine";
import type { FieldContext } from "@vinejs/vine/types";
import { DateTime } from "luxon";

import nationalIdService from "#services/national_id_service";

/** Persian / Arabic-Indic digits → ASCII, so a shopper typing on a Persian keyboard is accepted. */
export function toAsciiDigits(value: string): string {
    return value
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** `کد ملی` checksum — reported under the `national_id` rule so the message is localized. */
const nationalIdRule = vine.createRule((value: unknown, _options: undefined, field: FieldContext) => {
    if (typeof value !== "string") return;
    const digits = toAsciiDigits(value);
    if (!nationalIdService.validate(digits)) {
        field.report("The national ID is not valid", "national_id", field);
        return;
    }
    field.mutate(digits, field);
});

/** A calendar date (`YYYY-MM-DD`) in the past, no earlier than 1900 — a plausible birthday. */
const birthDateRule = vine.createRule((value: unknown, _options: undefined, field: FieldContext) => {
    if (typeof value !== "string") return;
    const parsed = DateTime.fromISO(value, { zone: "utc" });
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(value) && parsed.isValid;
    if (!valid || parsed.year < 1900 || parsed > DateTime.utc().startOf("day")) {
        field.report("The birth date is not valid", "birth_date", field);
    }
});

/**
 * `PATCH /api/v1/account/profile`. Every key is optional — the account page edits one field at a
 * time. `null` clears an optional field (national ID, birth date, gender).
 */
export const profileUpdateValidator = vine.compile(
    vine.object({
        first_name: vine.string().trim().minLength(1).maxLength(80).optional(),
        last_name: vine.string().trim().minLength(1).maxLength(80).optional(),
        national_id: vine.string().trim().use(nationalIdRule()).optional().nullable(),
        birth_date: vine.string().trim().use(birthDateRule()).optional().nullable(),
        gender: vine.enum(["male", "female"]).optional().nullable(),
        newsletter: vine.boolean().optional(),
    }),
);

/** `POST /api/v1/account/profile/email` — the address to verify. */
export const emailChangeValidator = vine.compile(
    vine.object({
        email: vine.string().trim().toLowerCase().email().maxLength(254),
    }),
);

/** `POST /api/v1/account/email/verify` — the token from the emailed link. */
export const emailVerifyValidator = vine.compile(
    vine.object({
        token: vine
            .string()
            .trim()
            .regex(/^[a-f0-9]{64}$/),
    }),
);
