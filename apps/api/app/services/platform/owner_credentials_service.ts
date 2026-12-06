import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import mail from "@adonisjs/mail/services/main";
import { DateTime } from "luxon";
import crypto from "node:crypto";

import { PlatformError } from "#exceptions/platform_error";
import { OwnerInviteMail } from "#mails/owner_invite_mail";
import { AccountService } from "#services/accounts/account_service";
import { generateTemporaryPassword } from "#services/accounts/temporary_password";
import { ShopMembers } from "#services/members/shop_members";
import { adminUrlFor } from "#services/platform/admin_url";
import env from "#start/env";

/** Invite links stay valid for a week — owners don't always act on the hand-off the same day. */
export const INVITE_TTL_DAYS = 7;
/** Max invites per tenant per rolling hour (protects the owner's inbox from a double-clicking operator). */
const INVITE_RATE_PER_HOUR = 3;

function admin() {
    return db.connection("postgres_admin");
}

export { generateTemporaryPassword };

function sha256(value: string): string {
    return crypto.createHash("sha256").update(value).digest("hex");
}

export interface OwnerRow {
    /** The owner's membership id (`users.id`). */
    id: number;
    accountId: number;
    tenantId: number;
    email: string | null;
    phone: string | null;
}

export interface OwnerCredentials {
    login: string;
    temporary_password: string;
    admin_url: string;
}

/**
 * Owner hand-off for a freshly provisioned (or locked-out) shop. The owner is the shop's primary
 * owner (`ShopMembers.primaryOwner`: the live `owner` membership with the lowest id), and the
 * credentials are its **account's** (`docs/multi-workspace.md` §5.1). Every secret here is single-use
 * and hashed at rest:
 *
 * - **Invite:** a `password_reset_tokens` row keyed on the account (`account_id`, `purpose='invite'`,
 *   SHA-256 digest only, 7-day TTL) whose plaintext travels exclusively inside the
 *   {@link OwnerInviteMail} link. Older unused invites are burned when a new one is issued, so only
 *   the latest link works. (P3-team replaces this with a team invitation.)
 * - **Reset credentials:** account-wide. It goes through `AccountService.setPassword`, so the person
 *   is signed out of **every** shop (every `act_` token deleted, every reset token burned, Composer
 *   sessions revoked), and returns the plaintext to the caller once.
 *
 * Runs on `postgres_admin` (control-plane, no request tenant context).
 */
export class OwnerCredentialsService {
    async findOwner(tenantId: number): Promise<OwnerRow | null> {
        const owner = await ShopMembers.primaryOwner(tenantId);
        if (!owner) return null;
        return { id: owner.userId, accountId: owner.accountId, tenantId, email: owner.email, phone: owner.phone };
    }

    /**
     * Issue a fresh invite token and queue the invite mail. `sent` is false when outbound mail is
     * disabled (`MAIL_NOTIFICATIONS_ENABLED=false`) — the token still exists so a later mail-enabled
     * resend isn't blocked, but the console must not claim delivery.
     */
    async sendInvite(tenantId: number): Promise<{ sent: boolean; expires_at: string }> {
        const tenant = await admin().from("tenants").where("id", tenantId).whereNull("deleted_at").first();
        if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
        const owner = await this.findOwner(tenantId);
        if (!owner?.email) {
            throw new PlatformError(422, "E_NO_OWNER_EMAIL", "The shop owner has no email address");
        }

        const recent = await admin()
            .from("password_reset_tokens")
            .where("account_id", owner.accountId)
            .where("purpose", "invite")
            .where("created_at", ">", DateTime.utc().minus({ hours: 1 }).toSQL()!)
            .count("* as n")
            .first();
        if (Number(recent?.n ?? 0) >= INVITE_RATE_PER_HOUR) {
            throw new PlatformError(409, "E_BUSY", "Too many invites for this shop — try again later");
        }

        const token = crypto.randomBytes(32).toString("hex");
        const now = DateTime.utc();
        const expiresAt = now.plus({ days: INVITE_TTL_DAYS });
        await admin().transaction(async (trx) => {
            await trx
                .from("password_reset_tokens")
                .where("account_id", owner.accountId)
                .where("purpose", "invite")
                .whereNull("used_at")
                .update({ used_at: now.toSQL()!, updated_at: now.toSQL()! });
            await trx.table("password_reset_tokens").insert({
                account_id: owner.accountId,
                token_hash: sha256(token),
                purpose: "invite",
                expires_at: expiresAt.toSQL()!,
                created_at: now.toSQL()!,
                updated_at: now.toSQL()!,
            });
        });

        let sent = false;
        if (env.get("MAIL_NOTIFICATIONS_ENABLED")) {
            const inviteUrl = `${adminUrlFor(String(tenant.slug))}/reset-password?token=${encodeURIComponent(token)}&invite=1`;
            try {
                await mail.sendLater(
                    new OwnerInviteMail({ to: owner.email, shopName: tenant.name, inviteUrl, expiresAt: expiresAt.toJSDate() }),
                );
                sent = true;
            } catch (err) {
                logger.warn({ err, tenantId }, "owner invite: send failed");
            }
        }
        return { sent, expires_at: expiresAt.toISO()! };
    }

    /**
     * Rotate the primary owner's **account** password, sign them out of every shop (tokens, reset
     * tokens, Composer sessions), and return the new secret once.
     */
    async resetCredentials(tenantId: number): Promise<OwnerCredentials> {
        const tenant = await admin().from("tenants").where("id", tenantId).whereNull("deleted_at").first();
        if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
        const owner = await this.findOwner(tenantId);
        if (!owner) throw new PlatformError(404, "E_NO_OWNER", "This shop has no owner account");

        const password = generateTemporaryPassword();
        await AccountService.setPassword(owner.accountId, password, { reason: "password" });

        return {
            login: (owner.email ?? owner.phone) as string,
            temporary_password: password,
            admin_url: adminUrlFor(String(tenant.slug)),
        };
    }
}
