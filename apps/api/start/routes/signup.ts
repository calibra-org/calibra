import type { HttpContext } from "@adonisjs/core/http";
import router from "@adonisjs/core/services/router";
import type { NextFn } from "@adonisjs/core/types/http";

import { signupPaused } from "#exceptions/signup_error";
import { signupConfig } from "#services/platform/signup_config";

/**
 * Self-serve signup for raayti.com/signup (PLAN P8.4): E2 slug-check, E3 otp, E4 verify, E5 create,
 * and entering a shop the phone already belongs to.
 * E1 (a public plan catalogue) is deliberately not built: it would publish prices the owner keeps off
 * the site, and E5 starts every shop on the default plan server-side.
 *
 * Tenant-less (`tenant_context_middleware` skips `/api/v1/signup`); global rows on `postgres_admin`.
 * Only the marketing server calls these, over `http://api:3333`; the public `api.` host answers them
 * 404 (`deploy/caddy/Caddyfile`, `@marketing_only`).
 *
 * The gate runs first: with `SIGNUP_MODE` unset or `closed` (the shipped default) every route answers
 * 503 `E_SIGNUP_PAUSED` before any budget is spent or any row is read. Per-IP and per-phone budgets
 * are consumed inside the controllers and services (`signupBuckets` in `start/limiter.ts`) so a
 * refusal carries its signup `E_*` code and `retry_after`.
 */
const SignupSlugCheckController = () => import("#controllers/signup/slug_check_controller");
const SignupOtpController = () => import("#controllers/signup/otp_controller");
const SignupController = () => import("#controllers/signup/signup_controller");

async function signupGate(_ctx: HttpContext, next: NextFn) {
    if (signupConfig().mode === "closed") throw signupPaused();
    return next();
}

router
    .group(() => {
        router.get("/slug-check", [SignupSlugCheckController, "show"]).as("signup.slug_check");
        router.post("/otp", [SignupOtpController, "store"]).as("signup.otp.store");
        router.post("/otp/verify", [SignupOtpController, "verify"]).as("signup.otp.verify");
        router.post("/", [SignupController, "store"]).as("signup.store");
        router.post("/enter", [SignupController, "enter"]).as("signup.enter");
    })
    .prefix("/api/v1/signup")
    .use(signupGate);
