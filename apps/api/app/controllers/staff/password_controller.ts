import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { createHash, randomBytes } from "node:crypto";

import { AccountDirectory } from "#services/accounts/account_directory";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { AccountService } from "#services/accounts/account_service";
import { deliverStaffMessage } from "#services/accounts/staff_delivery";
import { staffError } from "#services/accounts/staff_errors";
import { adminOrigin, adminUrlFor } from "#services/platform/admin_url";
import { staffForgotValidator, staffResetValidator } from "#validators/staff/staff_validator";

/** Minutes a staff reset link lives. */
export const STAFF_RESET_TTL_MINUTES = 60;

/** Reset links one account may be sent per hour (the answer stays `202` past it; nothing is sent). */
const RESETS_PER_HOUR = 3;

function sha256(value: string): string {
    return createHash("sha256").update(value).digest("hex");
}

function admin() {
    return db.connection("postgres_admin");
}

/**
 * The origin a staff reset link opens on. Until P4-admin serves `/reset-password` on the single admin
 * host, that host renders "unknown shop", so the link opens the per-shop admin of one of the
 * account's shops (an active one first, then the lowest id): that page redeems the account token
 * without reading the shop. An account in no shop gets {@link adminOrigin}. See the P2-auth review
 * notes in `docs/multi-workspace.md`.
 * TODO(P4-admin): every account's link opens `adminOrigin()`.
 */
export async function staffResetLinkOrigin(accountId: number | string): Promise<string> {
    const memberships = await AccountDirectory.memberships(accountId);
    const shop = memberships.find((m) => m.shop.status === "active")?.shop ?? memberships[0]?.shop;
    return shop ? adminUrlFor(shop.slug) : adminOrigin();
}

/**
 * Account-level password reset (`docs/multi-workspace.md` §5.1, §2.5). Tenant-less; tokens live in
 * `password_reset_tokens` keyed on `account_id` (sha256 only).
 */
export default class StaffPasswordController {
    /**
     * `POST /api/v1/staff/auth/password/forgot` — always `202` with the same body, whether or not an
     * account holds the email, is deactivated, or has used its hourly budget. A live account gets a
     * single-use link to `<origin>/reset-password?token=…` ({@link staffResetLinkOrigin}; older unused
     * reset links are burned), sent after the answer is decided.
     */
    async forgot(ctx: HttpContext) {
        const { email } = await ctx.request.validateUsing(staffForgotValidator);
        const account = (await admin()
            .from("accounts")
            .where("email", email.toLowerCase())
            .whereNull("deactivated_at")
            .select("id", "email", "locale")
            .first()) as { id: number | string; email: string; locale: string } | null;

        if (account) {
            const recent = (await admin()
                .from("password_reset_tokens")
                .where("account_id", String(account.id))
                .where("purpose", "reset")
                .where("created_at", ">", DateTime.utc().minus({ hours: 1 }).toJSDate())
                .count("* as n")
                .first()) as { n: number | string } | null;
            if (Number(recent?.n ?? 0) < RESETS_PER_HOUR) {
                const token = randomBytes(32).toString("hex");
                const now = DateTime.utc();
                await admin().transaction(async (trx) => {
                    await trx
                        .from("password_reset_tokens")
                        .where("account_id", String(account.id))
                        .where("purpose", "reset")
                        .whereNull("used_at")
                        .update({ used_at: now.toJSDate(), updated_at: now.toJSDate() });
                    await trx.table("password_reset_tokens").insert({
                        account_id: String(account.id),
                        token_hash: sha256(token),
                        purpose: "reset",
                        expires_at: now.plus({ minutes: STAFF_RESET_TTL_MINUTES }).toJSDate(),
                        created_at: now.toJSDate(),
                        updated_at: now.toJSDate(),
                    });
                });
                const origin = await staffResetLinkOrigin(account.id);
                void deliverStaffMessage({
                    kind: "reset",
                    to: account.email,
                    token,
                    url: `${origin}/reset-password?token=${encodeURIComponent(token)}`,
                    ttlMinutes: STAFF_RESET_TTL_MINUTES,
                    locale: account.locale,
                }).catch((error) => logger.warn({ err: error }, "staff: reset mail not sent"));
            }
        }
        return ctx.response.status(202).send({ data: { accepted: true } });
    }

    /**
     * `POST /api/v1/staff/auth/password/reset` — redeems a reset link or a console owner invite
     * (`purpose` `reset` or `invite`, both account-keyed) through `AccountService.setPassword`: the
     * account's hash written, every `act_` token deleted, every Composer session revoked. The link was
     * mailed to the account's email, so redeeming it also verifies that email. A shopper token (keyed on
     * a `users` row), a spent or an expired one → 422 `E_STAFF_RESET_INVALID`.
     */
    async reset(ctx: HttpContext) {
        const { token, password } = await ctx.request.validateUsing(staffResetValidator);
        const invalid = () =>
            staffError(ctx, "E_STAFF_RESET_INVALID", "reset_token_invalid", "The reset link is invalid or has expired.", 422, {
                field: "token",
            });

        const now = DateTime.utc();
        const claimed = (await admin()
            .from("password_reset_tokens")
            .where("token_hash", sha256(token))
            .whereNotNull("account_id")
            .whereNull("used_at")
            .where("expires_at", ">", now.toJSDate())
            .update({ used_at: now.toJSDate(), updated_at: now.toJSDate() })
            .returning(["account_id"])) as Array<{ account_id: number | string }>;
        const accountId = claimed[0]?.account_id;
        if (accountId === undefined) throw invalid();

        const account = (await admin()
            .from("accounts")
            .where("id", String(accountId))
            .whereNull("deactivated_at")
            .select("id", "email_verified_at")
            .first()) as { id: number | string; email_verified_at: Date | null } | null;
        if (!account) throw invalid();

        await AccountService.setPassword(account.id, password, { reason: "password" });
        if (!account.email_verified_at) {
            await admin().from("accounts").where("id", String(account.id)).update({ email_verified_at: now.toJSDate() });
            await invalidateAccountView([account.id]);
        }
        return { data: { reset: true } };
    }
}
