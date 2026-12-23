import type { HttpContext } from "@adonisjs/core/http";

import { SignupError } from "#exceptions/signup_error";
import { SignupService } from "#services/platform/signup_service";
import { spendSignupBucket } from "#services/platform/signup_verification_service";
import { IDEMPOTENCY_KEY_FORMAT, signupCreateValidator, signupEnterValidator } from "#validators/signup/signup_validator";

/** The UTM fields that carry a value, or null when none does. */
function cleanUtm(utm: Record<string, string | null | undefined> | null | undefined): Record<string, string> | null {
    if (!utm) return null;
    const entries = Object.entries(utm).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "",
    );
    return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/**
 * E5 `POST /api/v1/signup`: provisions a self-serve shop on a 14-day trial and answers the one-time
 * admin handoff URL. Needs an `Idempotency-Key` (UUID, one per verification): a repeat with the same
 * key replays the same shop with a fresh handoff. 5 creates an hour and 10 a day per IP. Like every
 * signup route it is reachable only from the marketing server (the public `api.` host answers 404).
 */
export default class SignupController {
    async store(ctx: HttpContext) {
        const idempotencyKey = ctx.request.header("idempotency-key")?.trim() ?? "";
        if (!IDEMPOTENCY_KEY_FORMAT.test(idempotencyKey)) {
            throw new SignupError(422, "E_IDEMPOTENCY_KEY_REQUIRED", "An Idempotency-Key header (UUID) is required.", {
                field: "Idempotency-Key",
            });
        }
        const payload = await ctx.request.validateUsing(signupCreateValidator);
        await spendSignupBucket("signupCreate", ctx.request.ip());
        await spendSignupBucket("signupCreateDay", ctx.request.ip());

        const result = await SignupService.create({
            verificationToken: payload.verification_token,
            idempotencyKey: idempotencyKey.toLowerCase(),
            shopName: payload.shop_name,
            slug: payload.slug,
            email: payload.email,
            password: payload.password,
            termsVersion: payload.terms_version,
            shopKind: payload.shop_kind,
            withSamples: payload.with_samples,
            utm: cleanUtm(payload.utm),
            ref: payload.ref,
            ip: ctx.request.ip(),
            userAgent: ctx.request.header("x-client-user-agent") || ctx.request.header("user-agent") || null,
        });

        ctx.response.status(201);
        return {
            data: {
                tenant: result.tenant,
                shop_url: result.shopUrl,
                admin_url: result.adminUrl,
                handoff_url: result.handoffUrl,
                handoff_expires_at: result.handoffExpiresAt.toISO(),
                trial_ends_at: result.trialEndsAt,
                status: result.status,
                replayed: result.replayed,
                samples: result.samples,
            },
        };
    }

    /**
     * `POST /api/v1/signup/enter`: the proved phone enters a shop it already belongs to. Answers the
     * one-time handoff URL; shares the create budgets, since both spend the same token.
     */
    async enter(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(signupEnterValidator);
        await spendSignupBucket("signupCreate", ctx.request.ip());
        await spendSignupBucket("signupCreateDay", ctx.request.ip());
        const { handoffUrl } = await SignupService.enter({
            verificationToken: payload.verification_token,
            shop: payload.shop,
        });
        return { data: { handoff_url: handoffUrl } };
    }
}
