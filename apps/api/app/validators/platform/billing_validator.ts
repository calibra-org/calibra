import vine from "@vinejs/vine";

/** Nullable free-text field on the seller profile. */
const text = (max = 300) => vine.string().trim().maxLength(max).nullable().optional();

/** ISO calendar date (`YYYY-MM-DD`). Range rules (≤ today, > today, …) live in the services. */
export const isoDate = () =>
    vine
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/);

export const BILLING_CYCLES = ["monthly", "yearly"] as const;

/**
 * `PATCH /billing/settings`. Shape and ranges here; cross-field rules (threshold ≥ grace, sequence
 * only increases, unique offsets, valid IANA zone) in `BillingSettingsService.update`.
 */
export const updateBillingSettingsValidator = vine.compile(
    vine.object({
        timezone: vine.string().trim().minLength(3).maxLength(64).optional(),
        invoice_prefix: vine
            .string()
            .trim()
            .toUpperCase()
            .regex(/^[A-Z0-9]{1,12}$/)
            .optional(),
        next_invoice_seq: vine.number().withoutDecimals().min(1).max(999_999_999).optional(),
        invoice_due_days: vine.number().withoutDecimals().min(0).max(90).optional(),
        renewal_lead_days: vine.number().withoutDecimals().min(0).max(60).optional(),
        grace_days: vine.number().withoutDecimals().min(0).max(60).optional(),
        suspension_threshold_days: vine.number().withoutDecimals().min(0).max(120).optional(),
        reminder_offsets: vine.array(vine.number().withoutDecimals().min(-30).max(60)).minLength(1).maxLength(8).optional(),
        reminders_enabled: vine.boolean().optional(),
        tax_rate_bp: vine.number().withoutDecimals().min(0).max(3000).optional(),
        seller_legal_name: text(),
        seller_national_id: text(32),
        seller_economic_code: text(32),
        seller_address: text(500),
        seller_phone: text(32),
        /** 16 digits, optionally grouped by spaces or dashes; stored digits-only. */
        bank_card_number: vine
            .string()
            .trim()
            .regex(/^(?:\d{4}[\s-]?){3}\d{4}$/)
            .transform((v) => v.replace(/[\s-]/g, ""))
            .nullable()
            .optional(),
        /** `IR` + 24 digits, spaces allowed on input; stored compact. */
        bank_iban: vine
            .string()
            .trim()
            .toUpperCase()
            .regex(/^IR(?:\s?\d){24}$/)
            .transform((v) => v.replace(/\s/g, ""))
            .nullable()
            .optional(),
        bank_account_holder: text(),
        bank_name: text(120),
        reply_to_email: vine.string().trim().email().maxLength(254).nullable().optional(),
    }),
);

/**
 * `PATCH /tenants/:id/subscription`. `effective` decides whether a plan / cycle change applies now
 * (no proration) or is scheduled for the next period (the default).
 */
export const updateSubscriptionValidator = vine.compile(
    vine.object({
        plan_id: vine.number().withoutDecimals().min(1).optional(),
        billing_cycle: vine.enum(BILLING_CYCLES).optional(),
        effective: vine.enum(["now", "next_period"] as const).optional(),
        price_override: vine.number().withoutDecimals().min(0).nullable().optional(),
        auto_invoice: vine.boolean().optional(),
        billing_name: text(200),
        billing_email: vine.string().trim().email().maxLength(254).nullable().optional(),
        billing_phone: text(32),
        notes: text(2000),
    }),
);

export const cancelSubscriptionValidator = vine.compile(
    vine.object({
        at_period_end: vine.boolean(),
        reason: vine.string().trim().minLength(3).maxLength(500),
    }),
);

export const reactivateSubscriptionValidator = vine.compile(
    vine.object({
        billing_cycle: vine.enum(BILLING_CYCLES).optional(),
    }),
);

export const extendTrialValidator = vine.compile(vine.object({ until: isoDate() }));
