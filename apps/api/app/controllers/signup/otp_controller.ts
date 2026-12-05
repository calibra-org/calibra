import type { HttpContext } from "@adonisjs/core/http";

import { SignupVerificationService } from "#services/platform/signup_verification_service";
import { signupOtpValidator, signupVerifyValidator } from "#validators/signup/signup_validator";

/**
 * E3 / E4: phone proof for raayti.com/signup. Called only by the marketing server, which forwards
 * the browser's IP (`X-Forwarded-For`, trusted through `TRUST_PROXY`); the public `api.` host answers
 * both 404. See `SignupVerificationService` for the order of checks and the limits.
 */
export default class SignupOtpController {
    /**
     * E3 `POST /api/v1/signup/otp`. The same 200 whether the phone is new, already owns shops, or the
     * request was a silently dropped bot.
     */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(signupOtpValidator);
        const result = await SignupVerificationService.requestCode({
            phone: payload.phone,
            website: payload.website,
            formStartedAt: payload.form_started_at,
            ip: ctx.request.ip(),
        });
        return { data: { expires_in: result.expiresIn, resend_in: result.resendIn } };
    }

    /** E4 `POST /api/v1/signup/otp/verify`: a single-use `svt_` token (20 minutes) and the phone's shops. */
    async verify(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(signupVerifyValidator);
        const result = await SignupVerificationService.verifyCode({
            phone: payload.phone,
            code: payload.code,
            ip: ctx.request.ip(),
        });
        return {
            data: {
                verification_token: result.token,
                expires_at: result.expiresAt.toISO(),
                phone: result.phone,
                existing_shops: result.existingShops,
            },
        };
    }
}
