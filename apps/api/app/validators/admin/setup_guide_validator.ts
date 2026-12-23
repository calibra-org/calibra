import vine from "@vinejs/vine";

/** `PATCH /api/v1/admin/setup-guide`. */
export const setupGuideValidator = vine.compile(
    vine.object({
        dismissed: vine.boolean({ strict: true }),
    }),
);
