import type { HttpContext } from "@adonisjs/core/http";

import { checkSignupSlug } from "#services/platform/signup_slug_policy";
import { spendSignupBucket } from "#services/platform/signup_verification_service";
import { signupSlugCheckValidator } from "#validators/signup/signup_validator";

/**
 * E2 `GET /api/v1/signup/slug-check?slug=`: whether a shop address can be had, why not
 * (`invalid | too_short | too_long | reserved | blocked | taken`) and up to three free alternatives.
 * Always 200 for a judged slug: slugs are public DNS labels, not secrets. 30 checks a minute per IP.
 */
export default class SignupSlugCheckController {
    async show(ctx: HttpContext) {
        const { slug } = await ctx.request.validateUsing(signupSlugCheckValidator, { data: ctx.request.qs() });
        await spendSignupBucket("signupSlugCheck", ctx.request.ip());
        return { data: await checkSignupSlug(slug) };
    }
}
