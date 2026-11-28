import { ProxyError } from "#/lib/queries/api-client";

/** Editor fields that can carry an inline server error. Keys match the editor's form state. */
export type CouponErrorField =
    | "code"
    | "descriptionFa"
    | "descriptionEn"
    | "discountType"
    | "amountPercent"
    | "amountMinor"
    | "startsAt"
    | "expiresAt"
    | "minimumAmount"
    | "maximumAmount"
    | "usageLimitGlobal"
    | "usageLimitPerUser"
    | "limitUsageToXItems"
    | "emailRestrictions";

export type CouponFieldErrors = Partial<Record<CouponErrorField, string>>;

/** What the editor shows after a rejected save. */
export interface CouponSaveError {
    /** First message per field, rendered under the matching input. */
    fieldErrors: CouponFieldErrors;
    /**
     * Messages that don't map to a visible input (product/category constraints, unknown fields,
     * domain errors), shown in the error banner. Empty when every message landed on a field.
     */
    otherMessages: string[];
    /** HTTP status, or `undefined` for network failures. */
    status: number | undefined;
}

const API_FIELD_TO_FORM: Record<string, CouponErrorField> = {
    code: "code",
    discount_type: "discountType",
    amount_percent: "amountPercent",
    amount_minor: "amountMinor",
    starts_at: "startsAt",
    expires_at: "expiresAt",
    minimum_amount: "minimumAmount",
    maximum_amount: "maximumAmount",
    usage_limit_global: "usageLimitGlobal",
    usage_limit_per_user: "usageLimitPerUser",
    limit_usage_to_x_items: "limitUsageToXItems",
    email_restrictions: "emailRestrictions",
};

/**
 * The editor always serializes translations as `[fa, en]` (see `serialize`), so the array index in
 * a VineJS path like `translations.1.description` identifies the locale.
 */
const TRANSLATION_INDEX_TO_FORM: Record<string, CouponErrorField> = {
    "0": "descriptionFa",
    "1": "descriptionEn",
};

function formFieldFor(apiField: string): CouponErrorField | undefined {
    const [head, index] = apiField.split(".");
    if (head === "translations" && index !== undefined) return TRANSLATION_INDEX_TO_FORM[index];
    return API_FIELD_TO_FORM[head];
}

interface ErrorEntry {
    message?: unknown;
    field?: unknown;
}

/**
 * Maps a failed coupon create/update into inline field errors plus banner messages. Reads the
 * API's `{ errors: [{ field, message }] }` envelope (VineJS 422s) and falls back to a top-level
 * `message`. 5xx bodies are deliberately ignored — in development they carry raw SQL / stack
 * text, so the editor shows its own translated "couldn't save" copy instead.
 */
export function parseCouponSaveError(error: unknown): CouponSaveError {
    if (!(error instanceof ProxyError)) return { fieldErrors: {}, otherMessages: [], status: undefined };
    if (error.status >= 500) return { fieldErrors: {}, otherMessages: [], status: error.status };

    const body = error.body as { errors?: unknown; message?: unknown } | undefined;
    const entries: ErrorEntry[] = Array.isArray(body?.errors) ? (body.errors as ErrorEntry[]) : [];
    const fieldErrors: CouponFieldErrors = {};
    const otherMessages: string[] = [];

    for (const entry of entries) {
        if (typeof entry?.message !== "string" || entry.message.length === 0) continue;
        const target = typeof entry.field === "string" ? formFieldFor(entry.field) : undefined;
        if (target === undefined) {
            if (!otherMessages.includes(entry.message)) otherMessages.push(entry.message);
            continue;
        }
        fieldErrors[target] ??= entry.message;
    }

    if (entries.length === 0 && typeof body?.message === "string" && body.message.length > 0) {
        otherMessages.push(body.message);
    }

    return { fieldErrors, otherMessages, status: error.status };
}

/** Whether the parsed error has anything to show beyond the generic "couldn't save" copy. */
export function hasDetail(parsed: CouponSaveError): boolean {
    return parsed.otherMessages.length > 0 || Object.keys(parsed.fieldErrors).length > 0;
}
