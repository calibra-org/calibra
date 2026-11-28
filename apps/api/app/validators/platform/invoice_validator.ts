import vine from "@vinejs/vine";

import { isoDate } from "#validators/platform/billing_validator";

const line = vine.object({
    kind: vine.enum(["plan", "setup", "discount", "adjustment", "custom"] as const),
    description: vine.string().trim().minLength(1).maxLength(300),
    quantity: vine.number().withoutDecimals().min(1).max(10_000),
    unit_amount: vine.number().withoutDecimals().min(0).max(1_000_000_000_000),
});

const lines = () => vine.array(line).minLength(1).maxLength(50);
const optionalText = (max: number) => vine.string().trim().maxLength(max).nullable().optional();

/** `POST /invoices` — totals are computed server-side; `issue=true` numbers it immediately. */
export const createInvoiceValidator = vine.compile(
    vine.object({
        tenant_id: vine.number().withoutDecimals().min(1),
        kind: vine.enum(["manual", "setup"] as const),
        lines: lines(),
        due_at: isoDate().nullable().optional(),
        notes: optionalText(2000),
        internal_note: optionalText(2000),
        issue: vine.boolean(),
    }),
);

/** `PATCH /invoices/:id` — drafts only. */
export const updateInvoiceValidator = vine.compile(
    vine.object({
        lines: lines().optional(),
        due_at: isoDate().nullable().optional(),
        notes: optionalText(2000),
        internal_note: optionalText(2000),
    }),
);

export const issueInvoiceValidator = vine.compile(vine.object({ due_at: isoDate().nullable().optional() }));

export const reasonValidator = vine.compile(vine.object({ reason: vine.string().trim().minLength(3).maxLength(500) }));

/**
 * `POST /invoices/:id/payments`. `gateway` is the reserved seam for a future PSP and is rejected here;
 * the reference requirement for card / bank transfers is enforced (with a field-tagged error) in
 * `PaymentService` so the code is stable.
 */
export const recordPaymentValidator = vine.compile(
    vine.object({
        amount: vine.number().withoutDecimals().min(1),
        method: vine.enum(["card_to_card", "bank_transfer", "cash", "other"] as const),
        reference: vine.string().trim().maxLength(120).nullable().optional(),
        paid_on: isoDate(),
        payer_name: optionalText(200),
        receipt_note: optionalText(1000),
        allow_duplicate_reference: vine.boolean().optional(),
    }),
);
