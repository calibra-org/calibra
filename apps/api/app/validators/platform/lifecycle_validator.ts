import vine from "@vinejs/vine";

export const REASON_CODES = ["non_payment", "client_request", "abuse", "migration", "technical", "other"] as const;

const reason = () => vine.string().trim().minLength(3).maxLength(500);

export const suspendTenantValidator = vine.compile(vine.object({ reason_code: vine.enum(REASON_CODES), reason: reason() }));

export const restoreTenantValidator = vine.compile(vine.object({ reason: reason() }));

/**
 * Archive needs the slug typed back (`confirm_slug`) as a deliberate-action guard.
 * `void_open_invoices` is accepted now and honoured once invoices exist (M4); default off.
 */
export const archiveTenantValidator = vine.compile(
    vine.object({
        reason_code: vine.enum(REASON_CODES),
        reason: reason(),
        confirm_slug: vine.string().trim().minLength(1).maxLength(64),
        void_open_invoices: vine.boolean().optional(),
    }),
);

export const unarchiveTenantValidator = vine.compile(vine.object({ reason: reason() }));

export const maintenanceValidator = vine.compile(
    vine.object({
        enabled: vine.boolean(),
        message: vine.string().trim().maxLength(500).nullable().optional(),
        /** ISO-8601 timestamp; parsed + checked in `TenantLifecycleService`. */
        until: vine.string().trim().maxLength(40).nullable().optional(),
    }),
);

export const pageValidator = vine.compile(
    vine.object({
        page: vine.number().min(1).withoutDecimals().optional(),
        limit: vine.number().min(1).max(100).withoutDecimals().optional(),
    }),
);
