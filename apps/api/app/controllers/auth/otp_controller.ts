import type { HttpContext } from "@adonisjs/core/http";
import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import User from "#models/user";
import { phoneAccountService } from "#services/account/phone_account_service";
import { normalizeIranianMobile } from "#services/messaging/phone";
import { recordAuthEvent } from "#services/metrics/domain_metrics";
import { OtpThrottledError, otpService } from "#services/otp_service";
import { currentTenantId } from "#services/tenant_context";
import UserTransformer from "#transformers/user_transformer";
import { otpRequestValidator, otpVerifyValidator } from "#validators/auth/otp_validator";

/**
 * One spelling per identifier: emails lowercased, Iranian mobiles in their local form
 * (`+98912…`, `0098912…`, Persian digits → `09…`), so a code requested one way verifies the other
 * way and one phone can only ever map to one account. Anything else passes through untouched.
 */
export function canonicalIdentifier(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.includes("@")) return trimmed.toLowerCase();
    return normalizeIranianMobile(trimmed) ?? trimmed;
}

/** 429 with `Retry-After` for a rate-limited or locked identifier. */
export function otpThrottledResponse(ctx: HttpContext, error: OtpThrottledError) {
    ctx.response.header("Retry-After", String(Math.max(1, error.retryAfterSeconds)));
    const message =
        error.code === "E_OTP_LOCKED"
            ? ctx.i18n.t("messages.errors.auth.otp_locked", {}, error.message)
            : ctx.i18n.t("messages.errors.auth.otp_rate_limited", {}, error.message);
    return ctx.response.status(429).send({ errors: [{ message, code: error.code }] });
}

/** 422 `E_INVALID_OTP` — one answer for a wrong, expired, used or never-issued code. */
export function invalidOtpResponse(ctx: HttpContext) {
    return ctx.response.status(422).send({
        errors: [
            {
                message: ctx.i18n.t("messages.errors.auth.invalid_otp", {}, "Invalid or expired code"),
                code: "E_INVALID_OTP",
            },
        ],
    });
}

/** `{ data: { user, token } }`, the success body of every OTP sign-in. */
async function sessionBody(user: User) {
    const token = await User.accessTokens.create(user);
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

/** A new email-identified shopper on the committed admin connection (see `verify`). */
async function createEmailUser(email: string, locale: string): Promise<User> {
    const now = DateTime.utc().toSQL()!;
    const admin = db.connection("postgres_admin");
    const inserted = await admin
        .table("users")
        .insert({
            tenant_id: Number(currentTenantId()),
            email,
            phone: null,
            password_hash: await hash.make(randomUUID()),
            role: "customer",
            locale,
            last_login_at: now,
            created_at: now,
            updated_at: now,
        })
        .returning(["id"]);
    return (await User.query({ client: admin }).where("id", Number(inserted[0].id)).firstOrFail()) as User;
}

/**
 * Phone/email OTP — the primary storefront auth flow, tenant-scoped via the request context. The
 * same phone at two different shops resolves to two distinct `users` rows (per-tenant uniqueness).
 */
export default class OtpController {
    /**
     * POST /api/v1/auth/otp/request — issues a code. Always returns 200, even for an unknown
     * identifier, so the endpoint can't be used to enumerate registered phones/emails. Shoppers only:
     * staff sign in through their global account.
     */
    async request(ctx: HttpContext) {
        const { identifier: raw, channel } = await ctx.request.validateUsing(otpRequestValidator);
        const identifier = canonicalIdentifier(raw);
        try {
            const { expiresIn } = await otpService.request(identifier, channel, "login");
            return { data: { expires_in: expiresIn } };
        } catch (error) {
            if (error instanceof OtpThrottledError) return otpThrottledResponse(ctx, error);
            throw error;
        }
    }

    /**
     * POST /api/v1/auth/otp/verify — on a valid code, find-or-create the shopper within the current
     * tenant and mint a bearer token. OTP-only users get a random unguessable password hash (the
     * column is NOT NULL); they can later set a password via the reset flow. A verified phone also
     * claims the shopper's earlier guest orders placed with it in this shop.
     *
     * Only shopper rows are found: a membership row carries no phone or email, so a staff member's
     * phone signs in (or creates) the shopper of that phone, a separate identity.
     */
    async verify(ctx: HttpContext) {
        const { identifier: raw, code } = await ctx.request.validateUsing(otpVerifyValidator);
        const identifier = canonicalIdentifier(raw);

        let ok: boolean;
        try {
            ok = await otpService.verify(identifier, code, "login");
        } catch (error) {
            if (error instanceof OtpThrottledError) {
                recordAuthEvent("login_locked");
                return otpThrottledResponse(ctx, error);
            }
            throw error;
        }
        if (!ok) {
            recordAuthEvent("login_fail");
            return invalidOtpResponse(ctx);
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
        let user = (await User.query()
            .where(column, value)
            .where("tenant_id", tenantId)
            .where("role", "customer")
            .first()) as User | null;

        if (user?.deletedAt) {
            recordAuthEvent("login_locked");
            return ctx.response.status(401).send({ errors: [{ message: "Account unavailable", code: "E_ACCOUNT_LOCKED" }] });
        }
        if (!user) {
            /**
             * New shoppers are written on the admin connection (committed immediately, explicit
             * tenant_id) rather than inside the request transaction: the access-token provider runs
             * on a separate connection and its FK to users(id) would not see a user still pending in
             * the uncommitted request transaction. OTP users get a random unguessable password hash
             * (column is NOT NULL) and can set a real one via the reset flow later.
             */
            user = isEmail
                ? await createEmailUser(value, ctx.i18n.locale ?? "fa")
                : (await phoneAccountService.findOrCreateUser(value, ctx.i18n.locale ?? "fa")).user;
        } else {
            user.lastLoginAt = DateTime.utc();
            await user.save();
        }

        const { customer } = await phoneAccountService.ensureCustomer(user, isEmail ? null : value);
        /**
         * The code just proved this phone belongs to the shopper, so the orders they placed as a guest
         * with it (this shop only) now show in their account.
         */
        if (!isEmail) await phoneAccountService.claimGuestOrders(customer, value, "otp_login", user.id);

        const body = await sessionBody(user);
        recordAuthEvent("login_success");
        return body;
    }
}
