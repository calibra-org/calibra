import vine from "@vinejs/vine";

/**
 * `POST /api/v1/leads` body. Only the shape is checked here: the phone is a loose string because
 * people type it every way (`۰۹۱۲۱۲۳۴۵۶۷`, `0912 123 4567`, `+989121234567`), and `LeadService`
 * normalises it and answers a non-Iranian number with a localized `E_LEAD_PHONE_INVALID`.
 *
 * `website` is the honeypot (a hidden field people never fill) and `form_started_at` is when the form
 * was rendered, in Unix seconds or milliseconds; both feed the silent bot drop.
 */
export const leadStoreValidator = vine.compile(
    vine.object({
        phone: vine.string().trim().minLength(1).maxLength(32),
        shop_name: vine.string().trim().maxLength(120).optional().nullable(),
        ref: vine.string().trim().maxLength(32).optional().nullable(),
        website: vine.string().maxLength(500).optional().nullable(),
        form_started_at: vine.number().min(0).optional().nullable(),
    }),
);
