import vine from "@vinejs/vine";

/**
 * `POST /api/v1/storefront/vitals` — one batch of Web Vitals for one visitor, forwarded by the
 * storefront BFF (the browser never calls this). Closed enums and shape-checked strings only;
 * `user_agent` is re-checked for bots and never stored.
 */
export const vitalsValidator = vine.compile(
    vine.object({
        visitor_id: vine
            .string()
            .trim()
            .regex(/^[A-Za-z0-9_-]{16,64}$/),
        device: vine.enum(["mobile", "tablet", "desktop"]),
        connection: vine.enum(["slow-2g", "2g", "3g", "4g"]).optional(),
        user_agent: vine.string().maxLength(1024).optional(),
        metrics: vine
            .array(
                vine.object({
                    name: vine.enum(["LCP", "INP", "CLS", "FCP", "TTFB"]),
                    value: vine.number().min(0),
                    id: vine
                        .string()
                        .trim()
                        .regex(/^[A-Za-z0-9._-]{1,64}$/),
                    path: vine.string().trim().minLength(1).maxLength(2048).startsWith("/"),
                    nav: vine
                        .enum([
                            "navigate",
                            "reload",
                            "back-forward",
                            "back-forward-cache",
                            "prerender",
                            "restore",
                            "soft-navigation",
                        ])
                        .optional(),
                    target: vine.string().maxLength(512).optional(),
                }),
            )
            .minLength(1)
            .maxLength(20),
    }),
);
