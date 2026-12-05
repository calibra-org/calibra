import vine from "@vinejs/vine";

/**
 * Who is signing in: `customer` (the storefront, the default — find-or-creates a shopper) or `admin`
 * (the shop admin's mobile sign-in — a live owner of this shop only, never creates anyone).
 */
export const OTP_AUDIENCES = ["customer", "admin"] as const;
export type OtpAudience = (typeof OTP_AUDIENCES)[number];

/**
 * OTP request: an `identifier` (phone in E.164 or an email), the delivery `channel` and the optional
 * `audience`. The identifier is validated loosely on purpose — the endpoint must not reveal whether a
 * given phone/email is registered, so format-only validation keeps the response uniform.
 */
export const otpRequestValidator = vine.compile(
    vine.object({
        identifier: vine.string().trim().minLength(3).maxLength(254),
        channel: vine.enum(["sms", "email"]),
        audience: vine.enum(OTP_AUDIENCES).optional(),
    }),
);

/** OTP verify: the same `identifier` and `audience` plus the 6-digit `code`. */
export const otpVerifyValidator = vine.compile(
    vine.object({
        identifier: vine.string().trim().minLength(3).maxLength(254),
        code: vine.string().trim().fixedLength(6),
        audience: vine.enum(OTP_AUDIENCES).optional(),
    }),
);
