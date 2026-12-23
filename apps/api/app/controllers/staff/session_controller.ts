import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import Account from "#models/account";
import { AccountOtpService } from "#services/accounts/account_otp_service";
import { AccountProfileService, invalidateAccountView } from "#services/accounts/account_profile_service";
import { AccountService } from "#services/accounts/account_service";
import { canTextStaff, deliverStaffMessage } from "#services/accounts/staff_delivery";
import { staffError, staffSmsUnavailable, staffThrottled } from "#services/accounts/staff_errors";
import { staffMe } from "#services/accounts/staff_me";
import { normalizeIranianMobile } from "#services/messaging/phone";
import { recordAuthEvent } from "#services/metrics/domain_metrics";
import { OtpThrottledError } from "#services/otp_service";
import { staffAccountObject } from "#transformers/staff_account_transformer";
import { staffLoginValidator, staffOtpRequestValidator, staffOtpVerifyValidator } from "#validators/staff/staff_validator";

/**
 * Mints a 30-day account token (`act_`) and answers `{ token, account, memberships }`
 * (`StaffSession`). Shared by login, phone login and the signup handoff.
 */
export async function issueStaffSession(account: Account, extra: Record<string, unknown> = {}) {
    await AccountProfileService.touchLogin(account.id);
    const token = await Account.accessTokens.create(account);
    recordAuthEvent("login_success");
    const view = await staffMe(account, null);
    return {
        data: {
            token: { type: "bearer", value: token.value!.release(), expires_at: token.expiresAt?.toISOString() ?? null },
            account: staffAccountObject(account),
            memberships: view.memberships,
            ...extra,
        },
    };
}

/** The live account holding `phone` (verified or not, §5.1), with its credentials, or `null`. */
async function accountByPhone(phone: string): Promise<Account | null> {
    const account = await Account.query({ client: db.connection("postgres_admin") })
        .where("phone", phone)
        .whereNull("deactivated_at")
        .first();
    return account ?? null;
}

/**
 * Global staff sign-in (`docs/multi-workspace.md` §5.1). Tenant-less: these routes carry no shop
 * header and open no tenant transaction; a person signs in once and reaches every shop they belong to.
 */
export default class StaffSessionController {
    /**
     * `POST /api/v1/staff/auth/login` — email + password. One `E_INVALID_CREDENTIALS` 401 for an
     * unknown email, a wrong password and a deactivated account alike (the unknown case still pays a
     * dummy hash).
     */
    async login(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const { email, password } = await ctx.request.validateUsing(staffLoginValidator);
        const account = await AccountProfileService.verifyLogin(email, password);
        if (!account) {
            recordAuthEvent("login_fail");
            throw staffError(ctx, "E_INVALID_CREDENTIALS", "invalid_credentials", "The email or password is incorrect.", 401);
        }
        return issueStaffSession(account);
    }

    /**
     * `POST /api/v1/staff/auth/otp/request` — a login code by SMS to an account's phone. The answer is
     * the same `202` whether or not an account holds the phone; only an account's phone gets a stored
     * code and a text (sent after the answer is decided, so a slow provider shows no difference).
     * With an SMS driver that delivers nothing every phone gets 503 `E_STAFF_SMS_UNAVAILABLE` instead,
     * decided before any account is looked up.
     */
    async requestCode(ctx: HttpContext) {
        const { phone: raw } = await ctx.request.validateUsing(staffOtpRequestValidator);
        const phone = normalizeIranianMobile(raw);
        if (!phone)
            throw staffError(ctx, "E_STAFF_PHONE_INVALID", "phone_invalid", "That mobile number is not valid.", 422, {
                field: "phone",
            });
        if (!canTextStaff(phone)) return staffSmsUnavailable(ctx);

        const account = await accountByPhone(phone);
        let issued;
        try {
            issued = await AccountOtpService.issue(
                { purpose: "login", channel: "sms", destination: phone, accountId: null },
                { store: account !== null },
            );
        } catch (error) {
            if (error instanceof OtpThrottledError) return staffThrottled(ctx, error);
            throw error;
        }
        if (account && issued.code) {
            void deliverStaffMessage({
                kind: "code",
                channel: "sms",
                to: phone,
                code: issued.code,
                ttlMinutes: Math.round(issued.expiresIn / 60),
                locale: account.locale,
            }).catch((error) => logger.warn({ err: error }, "staff: login code not sent"));
        }
        return ctx.response.status(202).send({ data: { expires_in: issued.expiresIn } });
    }

    /**
     * `POST /api/v1/staff/auth/otp/verify` — the code for the phone. Success marks the phone verified
     * and signs the account in; any mismatch is one `E_ACCOUNT_CODE_INVALID` 422.
     */
    async verifyCode(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const { phone: raw, code } = await ctx.request.validateUsing(staffOtpVerifyValidator);
        const phone = normalizeIranianMobile(raw);
        const invalid = () =>
            staffError(ctx, "E_ACCOUNT_CODE_INVALID", "invalid_code", "The code is wrong or has expired.", 422, {
                field: "code",
            });
        if (!phone) throw invalid();

        let ok = false;
        try {
            ok = await AccountOtpService.verify({ purpose: "login", destination: phone, accountId: null }, code);
        } catch (error) {
            if (error instanceof OtpThrottledError) return staffThrottled(ctx, error);
            throw error;
        }
        const account = ok ? await accountByPhone(phone) : null;
        if (!account) {
            recordAuthEvent("login_fail");
            throw invalid();
        }
        if (!account.phoneVerifiedAt) {
            const now = DateTime.utc();
            await db
                .connection("postgres_admin")
                .from("accounts")
                .where("id", String(account.id))
                .update({ phone_verified_at: now.toJSDate(), updated_at: now.toJSDate() });
            account.phoneVerifiedAt = now;
            await invalidateAccountView([account.id]);
        }
        return issueStaffSession(account);
    }

    /**
     * `POST /api/v1/staff/auth/logout` — deletes the current token. A person's own logout also revokes
     * the Composer editor sessions of every membership; a console impersonation token deletes only
     * itself, so an operator leaving never cuts off the real member's open editor.
     */
    async logout(ctx: HttpContext) {
        const account = ctx.account!;
        const token = ctx.accountToken!;
        await Account.accessTokens.delete(account, token.identifier);
        if (!ctx.accountImpersonation) await AccountService.revokeComposerSessions(account.id, "logout");
        return { data: { signed_out: true } };
    }
}
