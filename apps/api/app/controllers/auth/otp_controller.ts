import type { HttpContext } from "@adonisjs/core/http";
import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import Customer from "#models/customer";
import User from "#models/user";
import { recordAuthEvent } from "#services/metrics/domain_metrics";
import { OtpThrottledError, otpService } from "#services/otp_service";
import phoneService from "#services/phone_service";
import { tenantRequestStats } from "#services/platform/tenant_request_stats";
import { currentTenantId } from "#services/tenant_context";
import UserTransformer from "#transformers/user_transformer";
import { otpRequestValidator, otpVerifyValidator } from "#validators/auth/otp_validator";

/**
 * Phone/email OTP — the primary storefront auth flow, tenant-scoped via the request context. The
 * same phone at two different shops resolves to two distinct `users` rows (per-tenant uniqueness).
 */
export default class OtpController {
    /**
     * POST /api/v1/auth/otp/request — issues a code. Always returns 200, even for an unknown
     * identifier, so the endpoint can't be used to enumerate registered phones/emails.
     */
    async request(ctx: HttpContext) {
        const { identifier, channel } = await ctx.request.validateUsing(otpRequestValidator);
        try {
            const { expiresIn } = await otpService.request(identifier, channel, "login");
            return { data: { expires_in: expiresIn } };
        } catch (error) {
            if (error instanceof OtpThrottledError) return this.throttled(ctx, error);
            throw error;
        }
    }

    /** 429 with `Retry-After` for a rate-limited or locked identifier. */
    /**
     * Every shopper needs a `customers` row: the cart, checkout, and `/account/*` all key off it
     * (the cart middleware refuses an authenticated user without one). Email/password registration
     * creates it alongside the user; an OTP sign-up must too. Idempotent — also repairs shoppers
     * created by OTP before this existed. Names start blank and are filled in at checkout/profile.
     */
    private async ensureCustomer(user: User, phone: string | null): Promise<void> {
        const existing = await Customer.query().where("user_id", Number(user.id)).first();
        if (existing) return;
        await Customer.create({
            userId: user.id,
            firstName: "",
            lastName: "",
            phone: phone ? phoneService.normalize(phone, "IR") : null,
            countryDefault: "IR",
            isPayingCustomer: false,
            status: "active",
            acquisitionChannel: "otp",
        });
    }

    private throttled(ctx: HttpContext, error: OtpThrottledError) {
        ctx.response.header("Retry-After", String(Math.max(1, error.retryAfterSeconds)));
        const message =
            error.code === "E_OTP_LOCKED"
                ? ctx.i18n.t("messages.errors.auth.otp_locked", {}, error.message)
                : ctx.i18n.t("messages.errors.auth.otp_rate_limited", {}, error.message);
        return ctx.response.status(429).send({ errors: [{ message, code: error.code }] });
    }

    /**
     * POST /api/v1/auth/otp/verify — on a valid code, find-or-create the shopper within the current
     * tenant and mint a bearer token. OTP-only users get a random unguessable password hash (the
     * column is NOT NULL); they can later set a password via the reset flow.
     */
    async verify(ctx: HttpContext) {
        const { identifier, code } = await ctx.request.validateUsing(otpVerifyValidator);

        let ok: boolean;
        try {
            ok = await otpService.verify(identifier, code, "login");
        } catch (error) {
            if (error instanceof OtpThrottledError) {
                recordAuthEvent("login_locked");
                return this.throttled(ctx, error);
            }
            throw error;
        }
        if (!ok) {
            recordAuthEvent("login_fail");
            return ctx.response.status(422).send({
                errors: [
                    {
                        message: ctx.i18n.t("messages.errors.auth.invalid_otp", {}, "Invalid or expired code"),
                        code: "E_INVALID_OTP",
                    },
                ],
            });
        }

        const isEmail = identifier.includes("@");
        const column = isEmail ? "email" : "phone";
        const value = isEmail ? identifier.toLowerCase() : identifier;
        const tenantId = Number(currentTenantId());

        /**
         * Existing user lookup rides the request transaction (RLS-scoped to this tenant). The
         * explicit `tenant_id` predicate is belt-and-suspenders: it keeps the lookup correct even
         * where RLS is not enforced (e.g. a superuser connection), so the same phone at two tenants
         * resolves to two distinct users rather than leaking across the boundary.
         */
        let user = (await User.query().where(column, value).where("tenant_id", tenantId).first()) as User | null;

        if (user?.deletedAt) {
            recordAuthEvent("login_locked");
            return ctx.response.status(401).send({ errors: [{ message: "Account unavailable", code: "E_ACCOUNT_LOCKED" }] });
        }

        if (!user) {
            /**
             * Create new shoppers on the admin connection (committed immediately, explicit
             * tenant_id) rather than inside the request transaction: the access-token provider runs
             * on a separate connection and its FK to users(id) would not see a user still pending in
             * the uncommitted request transaction. OTP users get a random unguessable password hash
             * (column is NOT NULL) and can set a real one via the reset flow later.
             */
            const passwordHash = await hash.make(randomUUID());
            const now = DateTime.utc().toSQL()!;
            const inserted = await db
                .connection("postgres_admin")
                .table("users")
                .insert({
                    tenant_id: tenantId,
                    email: isEmail ? value : null,
                    phone: isEmail ? null : value,
                    password_hash: passwordHash,
                    role: "customer",
                    locale: ctx.i18n.locale ?? "fa",
                    last_login_at: now,
                    created_at: now,
                    updated_at: now,
                })
                .returning(["id"]);
            user = (await User.query({ client: db.connection("postgres_admin") })
                .where("id", Number(inserted[0].id))
                .firstOrFail()) as User;
        } else {
            user.lastLoginAt = DateTime.utc();
            await user.save();
        }

        if (user.role === "customer") {
            await this.ensureCustomer(user, isEmail ? null : value);
        }

        const token = await User.accessTokens.create(user);
        recordAuthEvent("login_success");
        if (user.role === "admin") tenantRequestStats.recordAdminLogin(Number(user.tenantId));

        return {
            data: {
                user: new UserTransformer(user).toObject(),
                token: {
                    type: "bearer",
                    value: token.value!.release(),
                    expires_at: token.expiresAt?.toISOString() ?? null,
                },
            },
        };
    }
}
