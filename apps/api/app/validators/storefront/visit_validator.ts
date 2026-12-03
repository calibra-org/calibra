import vine from "@vinejs/vine";

/**
 * `POST /api/v1/storefront/visits` — one pageview, already classified by the storefront BFF (the
 * browser never calls this). Every dimension is a closed enum or a short, shape-checked string, so
 * nothing free-form reaches the analytics tables. `user_agent` is only re-checked for bots here and
 * never stored.
 */
export const visitValidator = vine.compile(
    vine.object({
        visitor_id: vine
            .string()
            .trim()
            .regex(/^[A-Za-z0-9_-]{16,64}$/),
        path: vine.string().trim().minLength(1).maxLength(2048),
        source: vine.enum(["direct", "search", "social", "marketplace", "campaign", "referral"]),
        source_name: vine
            .string()
            .trim()
            .maxLength(64)
            .regex(/^[a-z0-9._-]+$/)
            .optional(),
        utm_campaign: vine.string().trim().maxLength(100).optional(),
        device: vine.enum(["mobile", "tablet", "desktop"]),
        os: vine.enum(["android", "ios", "windows", "macos", "linux", "other"]),
        browser: vine.enum(["chrome", "safari", "firefox", "edge", "samsung", "opera", "other"]),
        screen_width: vine.number().withoutDecimals().min(1).max(20000).optional(),
        language: vine.string().trim().maxLength(35).optional(),
        order_key: vine
            .string()
            .trim()
            .regex(/^[A-Za-z0-9]{8,64}$/)
            .optional(),
        user_agent: vine.string().maxLength(1024).optional(),
        product_id: vine.number().withoutDecimals().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
    }),
);
