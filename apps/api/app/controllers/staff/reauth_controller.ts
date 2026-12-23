import type { HttpContext } from "@adonisjs/core/http";
import hash from "@adonisjs/core/services/hash";
import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";

import { TeamErrors } from "#exceptions/team_error";
import Account from "#models/account";
import { AccountOtpService } from "#services/accounts/account_otp_service";
import { canTextStaff, deliverStaffMessage } from "#services/accounts/staff_delivery";
import { staffThrottled } from "#services/accounts/staff_errors";
import { isReauthPurpose, ReauthService } from "#services/auth/reauth_service";
import { maskRecipient } from "#services/messaging/phone";
import { OtpThrottledError } from "#services/otp_service";
import { reauthValidator } from "#validators/team/team_validator";

/** The signed-in, live account with its credentials (read on `postgres_admin`). */
async function liveAccount(ctx: HttpContext): Promise<Account> {
    return Account.query({ client: db.connection("postgres_admin") })
        .where("id", String(ctx.account!.id))
        .whereNull("deactivated_at")
        .firstOrFail();
}

/** The account's phone when it is verified, else `null` (only a verified phone may prove presence). */
function verifiedPhone(account: Account): string | null {
    return account.phone && account.phoneVerifiedAt ? account.phone : null;
}

/**
 * Fresh proof of presence before an owner closes a shop or hands it to someone else
 * (`docs/multi-workspace.md` §4.2). Two proofs are accepted: the account password, or a code texted
 * to the account's verified phone. The code path exists because public signup lets an owner skip the
 * password (they sign in by phone), so for them the password is a random one they never saw. Both
 * answer the same five-minute, single-use `rat_` token bound to this account and this `act_` token.
 * An impersonation token never gets here (`accountAuth({ impersonation: "refuse" })`).
 */
export default class StaffReauthController {
    /**
     * `POST /api/v1/staff/auth/reauth/code` — texts a re-auth code to the account's verified phone and
     * answers `202 { destination, expires_in }` (the phone masked). An account without a verified
     * phone → 422 `E_REAUTH_PHONE_REQUIRED` (it confirms with its password); the account-code budget
     * spent → 429; the SMS provider down (or the `log` driver, which delivers
     * nothing) → 503 `E_REAUTH_CODE_UNAVAILABLE`.
     */
    async requestCode(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const account = await liveAccount(ctx);
        const phone = verifiedPhone(account);
        if (!phone) throw TeamErrors.reauthPhoneRequired();
        if (!canTextStaff(phone)) throw TeamErrors.reauthCodeUnavailable();

        let issued;
        try {
            issued = await AccountOtpService.issue({
                purpose: "reauth",
                channel: "sms",
                destination: phone,
                accountId: account.id,
            });
        } catch (error) {
            if (error instanceof OtpThrottledError) return staffThrottled(ctx, error);
            throw error;
        }
        try {
            await deliverStaffMessage({
                kind: "code",
                channel: "sms",
                to: phone,
                code: issued.code!,
                ttlMinutes: Math.round(issued.expiresIn / 60),
                locale: account.locale,
            });
        } catch (error) {
            logger.warn({ err: error }, "staff: re-auth code not sent");
            throw TeamErrors.reauthCodeUnavailable();
        }
        return ctx.response.status(202).send({ data: { destination: maskRecipient(phone), expires_in: issued.expiresIn } });
    }

    /**
     * `POST /api/v1/staff/auth/reauth { password } | { code }` (+ optional `purpose`, which binds the
     * token to one decision, `docs/mcp.md` §7.3) — answers `{ reauth_token, expires_in }`.
     * A wrong password is 422 `E_REAUTH_FAILED` on `password`; a wrong, spent or expired code (or one
     * sent before the phone changed) is 422 `E_REAUTH_CODE_INVALID` on `code`.
     */
    async store(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const { password, code, purpose } = await ctx.request.validateUsing(reauthValidator);
        const account = await liveAccount(ctx);
        if (code !== undefined) {
            const phone = verifiedPhone(account);
            let ok = false;
            try {
                ok =
                    phone !== null &&
                    (await AccountOtpService.verify({ purpose: "reauth", destination: phone, accountId: account.id }, code));
            } catch (error) {
                if (error instanceof OtpThrottledError) return staffThrottled(ctx, error);
                throw error;
            }
            if (!ok) throw TeamErrors.reauthCodeInvalid();
        } else {
            const ok = await hash.use("scrypt").verify(account.passwordHash, password ?? "");
            if (!ok) throw TeamErrors.reauthFailed();
        }
        const issued = await ReauthService.issue(
            account.id,
            String(ctx.accountToken!.identifier),
            isReauthPurpose(purpose) ? purpose : null,
        );
        return { data: { reauth_token: issued.token, expires_in: issued.expiresIn } };
    }
}
