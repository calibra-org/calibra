import { shopPathPrefix } from "@raayti/composer/locales";
import { DateTime } from "luxon";
import crypto from "node:crypto";

import { AccountRuleException } from "#exceptions/domain_exceptions";
import EmailVerificationToken from "#models/email_verification_token";
import User from "#models/user";
import { messagingService } from "#services/messaging/messaging_service";
import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";
import { withTenantTransaction } from "#services/tenant_context";

/** How long an emailed verification link stays valid. */
export const EMAIL_VERIFICATION_TTL_HOURS = 24;

/** Minimum gap between two verification emails for the same shopper (resend throttle). */
const RESEND_COOLDOWN_SECONDS = 60;

function digest(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
}

/** Throws `E_EMAIL_TAKEN` (409) when another account in this shop already uses `email`. */
async function assertEmailFree(email: string, userId: bigint | number): Promise<void> {
    const other = await User.query().where("email", email).whereNot("id", Number(userId)).whereNull("deleted_at").first();
    if (other) {
        throw new AccountRuleException("E_EMAIL_TAKEN", "This email is already used by another account", 409);
    }
}

/**
 * Email change with proof of ownership. Requesting stores a pending row (SHA-256 digest of a
 * single-use token) and mails the link through the messaging engine; the address only becomes the
 * account email — stamped `email_verified_at` — when the link is opened. Until then the old email
 * (if any) stays in place.
 */
export const emailVerificationService = {
    async request(user: User, email: string): Promise<{ pendingEmail: string; queued: boolean; token: string }> {
        const normalized = email.trim().toLowerCase();
        if (typeof user.email === "string" && user.email.toLowerCase() === normalized && user.emailVerifiedAt) {
            throw new AccountRuleException("E_EMAIL_ALREADY_VERIFIED", "This email is already verified on your account", 422);
        }
        await assertEmailFree(normalized, user.id);

        const recent = await EmailVerificationToken.query()
            .where("user_id", Number(user.id))
            .where("created_at", ">", DateTime.utc().minus({ seconds: RESEND_COOLDOWN_SECONDS }).toSQL()!)
            .first();
        if (recent) {
            throw new AccountRuleException(
                "E_EMAIL_VERIFY_THROTTLED",
                "Please wait a minute before requesting another email",
                429,
            );
        }

        const token = crypto.randomBytes(32).toString("hex");
        const tokenHash = digest(token);
        await withTenantTransaction(async (trx) => {
            await EmailVerificationToken.query({ client: trx })
                .where("user_id", Number(user.id))
                .whereNull("used_at")
                .update({ usedAt: DateTime.utc().toSQL() });
            await EmailVerificationToken.create(
                {
                    userId: user.id,
                    email: normalized,
                    tokenHash,
                    expiresAt: DateTime.utc().plus({ hours: EMAIL_VERIFICATION_TTL_HOURS }),
                },
                { client: trx },
            );
        });

        const shop = await shopIdentity(user.tenantId);
        const origin = await storefrontUrlFor(shop);
        const localePrefix = shopPathPrefix(user.locale);
        const url = `${origin}${localePrefix}/verify-email?token=${encodeURIComponent(token)}`;
        const deliveries = await messagingService.enqueue({
            type: "email_verification",
            to: { email: normalized, locale: user.locale },
            params: { ttl_hours: EMAIL_VERIFICATION_TTL_HOURS },
            secret: { url },
            idempotencyKey: `email_verification:${tokenHash.slice(0, 32)}`,
            entity: { kind: "user", id: user.id },
        });
        return { pendingEmail: normalized, queued: deliveries.length > 0, token };
    },

    /** The address awaiting verification for `user`, or null. */
    async pending(user: User): Promise<string | null> {
        const row = await EmailVerificationToken.query()
            .where("user_id", Number(user.id))
            .whereNull("used_at")
            .where("expires_at", ">", DateTime.utc().toSQL()!)
            .orderBy("id", "desc")
            .first();
        return row?.email ?? null;
    },

    /**
     * Consume a token: the address becomes the account email and is marked verified. Unknown,
     * expired or used tokens are one indistinguishable `E_EMAIL_TOKEN_INVALID` (422).
     */
    async verify(token: string): Promise<User> {
        const row = await EmailVerificationToken.query().where("token_hash", digest(token)).first();
        if (!row || row.usedAt || row.expiresAt < DateTime.utc()) {
            throw new AccountRuleException("E_EMAIL_TOKEN_INVALID", "This verification link is invalid or has expired", 422);
        }
        const user = (await User.query().where("id", Number(row.userId)).whereNull("deleted_at").first()) as User | null;
        if (!user) {
            throw new AccountRuleException("E_EMAIL_TOKEN_INVALID", "This verification link is invalid or has expired", 422);
        }
        await assertEmailFree(row.email, user.id);
        await withTenantTransaction(async (trx) => {
            row.useTransaction(trx);
            row.usedAt = DateTime.utc();
            await row.save();
            user.useTransaction(trx);
            user.email = row.email;
            user.emailVerifiedAt = DateTime.utc();
            await user.save();
        });
        return user;
    },
};
