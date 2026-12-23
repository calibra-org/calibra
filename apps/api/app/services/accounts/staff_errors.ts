import type { HttpContext } from "@adonisjs/core/http";

import { StaffRuleException } from "#exceptions/domain_exceptions";
import { OtpThrottledError } from "#services/otp_service";

/**
 * A staff-route refusal with its message from `messages.errors.staff.<key>` in the request locale
 * (Persian by default) and the stable `code`.
 */
export function staffError(
    ctx: HttpContext,
    code: string,
    key: string,
    fallback: string,
    status = 422,
    meta?: Record<string, unknown>,
): StaffRuleException {
    return new StaffRuleException(code, ctx.i18n.t(`messages.errors.staff.${key}`, {}, fallback), status, meta);
}

/** Answers a throttled code request or guess: 429 + `Retry-After`, the OTP codes the shopper routes use. */
export function staffThrottled(ctx: HttpContext, error: OtpThrottledError) {
    const locked = error.code === "E_OTP_LOCKED";
    ctx.response.header("Retry-After", String(Math.max(1, error.retryAfterSeconds)));
    return ctx.response.status(429).send({
        errors: [
            {
                code: error.code,
                message: ctx.i18n.t(
                    `messages.errors.staff.${locked ? "code_locked" : "code_throttled"}`,
                    {},
                    locked ? "Too many wrong codes. Try again later." : "Too many requests. Try again later.",
                ),
                retry_after: error.retryAfterSeconds,
            },
        ],
    });
}

/** 503 `E_STAFF_SMS_UNAVAILABLE`: no code can be texted. An answer, not an exception, so it is not reported per try. */
export function staffSmsUnavailable(ctx: HttpContext) {
    return ctx.response.status(503).send({
        errors: [
            {
                code: "E_STAFF_SMS_UNAVAILABLE",
                message: ctx.i18n.t("messages.errors.staff.sms_unavailable", {}, "We cannot send codes right now."),
            },
        ],
    });
}
