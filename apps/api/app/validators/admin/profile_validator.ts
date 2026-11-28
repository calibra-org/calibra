import vine from "@vinejs/vine";

/**
 * `PATCH /admin/profile`. Every field optional; an omitted field is left untouched. `email` cannot be
 * cleared — it is the admin login handle — while `phone` and `display_name` accept `null` to clear.
 */
export const updateAdminProfileValidator = vine.compile(
    vine.object({
        display_name: vine.string().trim().maxLength(120).nullable().optional(),
        email: vine.string().trim().email().maxLength(254).optional(),
        phone: vine.string().trim().minLength(5).maxLength(32).nullable().optional(),
        locale: vine.enum(["fa", "en"]).optional(),
    }),
);

/**
 * `POST /admin/profile/password`. The current password is re-verified; the new one must differ and
 * be confirmed. `revoke_other_sessions` (default true) signs every other device out.
 */
export const changeAdminPasswordValidator = vine.compile(
    vine.object({
        current_password: vine.string().minLength(1).maxLength(200),
        password: vine.string().minLength(8).maxLength(200).confirmed({ confirmationField: "password_confirmation" }),
        revoke_other_sessions: vine.boolean().optional(),
    }),
);
