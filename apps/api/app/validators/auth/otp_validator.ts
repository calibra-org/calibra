import vine from "@vinejs/vine";

/**
 * Who is signing in. Only `customer` (the storefront, the default — find-or-creates a shopper): staff
 * sign in through their global account (`docs/multi-workspace.md` §2.3), so the former `admin`
 * audience is refused with a 422 rather than silently treated as a shopper sign-in.
 */
export const OTP_AUDIENCES = ["customer"] as const;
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
