import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";
import crypto from "node:crypto";

import PasswordResetToken from "#models/password_reset_token";
import type User from "#models/user";
import { messagingService } from "#services/messaging/messaging_service";
import { adminOriginFor, shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";

export type AccountLinkPurpose = "reset" | "invite";

export interface AccountLinkResult {
    /** Plaintext token — returned only so non-production callers can surface it in dev tooling. */
    token: string;
    queued: boolean;
}

/**
 * Mint a single-use set-password token (SHA-256 digest at rest) and queue the email carrying its
 * link through the messaging engine. Shop owners (`role = admin`) land on the shop admin's
 * `/reset-password` page; shoppers on the storefront's. `invite` links add `&invite=1` so the page
 * shows the welcome copy. The plaintext token exists only in the encrypted outbox row, the email,
 * and this function's return value — callers must never log it.
 */
export async function sendAccountLink(
    user: User,
    purpose: AccountLinkPurpose,
    ttlMinutes: number,
    opts: { trx?: TransactionClientContract } = {},
): Promise<AccountLinkResult> {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    await PasswordResetToken.create(
        { userId: user.id, tokenHash, purpose, expiresAt: DateTime.utc().plus({ minutes: ttlMinutes }) },
        opts.trx ? { client: opts.trx } : undefined,
    );

    const shop = await shopIdentity(user.tenantId);
    const origin = user.role === "admin" ? adminOriginFor(shop) : await storefrontUrlFor(shop);
    const url = `${origin}/reset-password?token=${encodeURIComponent(token)}${purpose === "invite" ? "&invite=1" : ""}`;

    const deliveries = user.email
        ? await messagingService.enqueue({
              type: purpose === "invite" ? "account_invite" : "password_reset",
              to: { email: user.email, locale: user.locale },
              params: { ttl_minutes: ttlMinutes, audience: user.role === "admin" ? "admin" : "shopper" },
              secret: { url },
              idempotencyKey: `${purpose}:${tokenHash.slice(0, 32)}`,
              entity: { kind: "user", id: user.id },
          })
        : [];
    return { token, queued: deliveries.length > 0 };
}
