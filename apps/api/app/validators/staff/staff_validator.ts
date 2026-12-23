import vine from "@vinejs/vine";

/** New staff passwords: 8–128 characters with at least one letter and one digit (the shopper rule). */
const passwordRule = vine
    .string()
    .minLength(8)
    .maxLength(128)
    .regex(/^(?=.*[A-Za-z])(?=.*\d).+$/);

/** `POST /staff/auth/login`. The password is not rule-checked here: a weak legacy one must still verify. */
export const staffLoginValidator = vine.compile(
    vine.object({
        email: vine.string().trim().email().maxLength(254),
        password: vine.string().minLength(1).maxLength(200),
    }),
);

/** `POST /staff/auth/otp/request`. The phone is normalised (and refused) by the controller. */
export const staffOtpRequestValidator = vine.compile(
    vine.object({
        phone: vine.string().trim().minLength(5).maxLength(32),
    }),
);

/** `POST /staff/auth/otp/verify`. */
export const staffOtpVerifyValidator = vine.compile(
    vine.object({
        phone: vine.string().trim().minLength(5).maxLength(32),
        code: vine.string().trim().minLength(4).maxLength(12),
    }),
);

/** `POST /staff/auth/password/forgot`: never says whether the address exists. */
export const staffForgotValidator = vine.compile(
    vine.object({
        email: vine.string().trim().email().maxLength(254),
    }),
);

/** `POST /staff/auth/password/reset`: 32 random bytes as 64 lowercase hex characters. */
export const staffResetValidator = vine.compile(
    vine.object({
        token: vine.string().regex(/^[a-f0-9]{64}$/),
        password: passwordRule,
    }),
);

/** `POST /staff/auth/handoff/exchange`: the shape is checked by `looksLikeSignupHandoff`. */
export const staffHandoffValidator = vine.compile(
    vine.object({
        code: vine.string().trim().maxLength(200),
    }),
);

/** `PATCH /staff/me`: display name (`null` / `""` clears) and locale; contacts have their own routes. */
export const staffProfileValidator = vine.compile(
    vine.object({
        display_name: vine.string().trim().maxLength(120).nullable().optional(),
        locale: vine.enum(["fa", "en"]).optional(),
    }),
);

/**
 * `POST /staff/me/password`: the current password, or a fresh `reauth_token` (an owner who signed up
 * by phone never saw the generated password, so the SMS re-auth proof stands in for it).
 */
export const staffPasswordValidator = vine.compile(
    vine.object({
        current_password: vine.string().minLength(1).maxLength(200).optional().requiredIfMissing("reauth_token"),
        reauth_token: vine.string().maxLength(128).optional(),
        password: passwordRule.clone().confirmed({ confirmationField: "password_confirmation" }),
    }),
);

/** `POST /staff/me/email`: the current password, or a fresh `reauth_token` as for the password. */
export const staffEmailChangeValidator = vine.compile(
    vine.object({
        email: vine.string().trim().email().maxLength(254),
        current_password: vine.string().minLength(1).maxLength(200).optional().requiredIfMissing("reauth_token"),
        reauth_token: vine.string().maxLength(128).optional(),
    }),
);

/** `POST /staff/me/email/confirm`. */
export const staffEmailConfirmValidator = vine.compile(
    vine.object({
        email: vine.string().trim().email().maxLength(254),
        code: vine.string().trim().minLength(4).maxLength(12),
    }),
);

/** `POST /staff/me/phone`. */
export const staffPhoneChangeValidator = vine.compile(
    vine.object({
        phone: vine.string().trim().minLength(5).maxLength(32),
        current_password: vine.string().minLength(1).maxLength(200),
    }),
);

/** `POST /staff/me/phone/confirm`. */
export const staffPhoneConfirmValidator = vine.compile(
    vine.object({
        phone: vine.string().trim().minLength(5).maxLength(32),
        code: vine.string().trim().minLength(4).maxLength(12),
    }),
);
