import app from "@adonisjs/core/services/app";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";
import crypto from "node:crypto";

import PasswordResetToken from "#models/password_reset_token";
import type User from "#models/user";
import { messagingService } from "#services/messaging/messaging_service";
import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";

export type AccountLinkPurpose = "reset" | "invite";

/** Account invites (a customer created or converted with a set-password link) stay valid for a week, like owner invites. */
export const ACCOUNT_INVITE_TTL_MINUTES = 7 * 24 * 60;

/**
 * Reset/invite tokens are emailed, never returned — except outside production, where echoing the
 * plaintext lets local tooling and specs follow the link without opening Mailpit.
 */
export function devEchoToken(token: string | null): string | null {
    return app.inProduction ? null : token;
}

/**
 * A random password nobody knows, for a shopper account whose owner sets the real one through an
 * invite link. It satisfies the password rule, and the model hashes it like any plaintext.
 */
export function unusablePassword(): string {
    return `tmp-${crypto.randomBytes(16).toString("hex")}A1`;
}

export interface AccountLinkResult {
    /** Plaintext token — returned only so non-production callers can surface it in dev tooling. */
    token: string;
    queued: boolean;
}

/**
 * Mint a single-use set-password token (SHA-256 digest at rest) and queue the email carrying its
 * link through the messaging engine. **Shoppers only**: the link opens the storefront's
 * `/reset-password` page. A membership row has no password (staff credentials live on the account,
 * reset through `/api/v1/staff/auth/password/*`), so passing one throws. `invite` links add
 * `&invite=1` so the page shows the welcome copy. The plaintext token exists only in the encrypted outbox row, the email,
 * and this function's return value — callers must never log it.
 */
export async function sendAccountLink(
    user: User,
    purpose: AccountLinkPurpose,
    ttlMinutes: number,
    opts: { trx?: TransactionClientContract } = {},
): Promise<AccountLinkResult> {
    if (user.role !== "customer") throw new Error("sendAccountLink is for shoppers; staff reset through their account");
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    await PasswordResetToken.create(
        { userId: user.id, tokenHash, purpose, expiresAt: DateTime.utc().plus({ minutes: ttlMinutes }) },
        opts.trx ? { client: opts.trx } : undefined,
    );

    const shop = await shopIdentity(user.tenantId);
    const origin = await storefrontUrlFor(shop);
    const url = `${origin}/reset-password?token=${encodeURIComponent(token)}${purpose === "invite" ? "&invite=1" : ""}`;

    const deliveries = user.email
        ? await messagingService.enqueue({
              type: purpose === "invite" ? "account_invite" : "password_reset",
              to: { email: user.email, locale: user.locale },
              params: { ttl_minutes: ttlMinutes, audience: "shopper" },
              secret: { url },
              idempotencyKey: `${purpose}:${tokenHash.slice(0, 32)}`,
              entity: { kind: "user", id: user.id },
          })
        : [];
    return { token, queued: deliveries.length > 0 };
}
