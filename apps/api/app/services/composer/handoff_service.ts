import { DateTime } from "luxon";

import ComposerHandoffToken from "#models/composer_handoff_token";
import { hashToken, looksLikeToken, mintToken } from "#services/composer/tokens";
import { currentTrx } from "#services/tenant_context";

/**
 * The admin → shop handoff. The admin mints a one-time token bound to the tenant, the user and the
 * page; the shop's `/__editor/start` route handler exchanges it server-side within 60 seconds. Only
 * the sha256 is stored, the raw token is returned exactly once.
 */
export const HANDOFF_TTL_SECONDS = 60;

/** The fixed pages an editor can open on (the canvas sample); content pages are `page:<id>`. */
export const HANDOFF_PAGES = ["home", "product", "listing", "login"] as const;

export async function mintHandoff(userId: number, page: string): Promise<{ token: string; expiresAt: DateTime }> {
    const token = mintToken("cht_");
    const now = DateTime.utc();
    const expiresAt = now.plus({ seconds: HANDOFF_TTL_SECONDS });
    await ComposerHandoffToken.create({ userId, page, tokenHash: hashToken(token), createdAt: now, expiresAt });
    return { token, expiresAt };
}

export type ConsumeResult = { ok: true; userId: number; page: string } | { ok: false; reason: "unknown" | "spent" };

/**
 * Consumes a token atomically: one conditional `UPDATE … WHERE consumed_at IS NULL AND expires_at >
 * now() RETURNING` on the request transaction, so two racing exchanges cannot both win. A token of
 * another tenant is invisible under RLS (and the explicit tenant filter), i.e. `unknown`.
 */
export async function consumeHandoff(raw: unknown, tenantId: bigint, ip: string): Promise<ConsumeResult> {
    if (!looksLikeToken(raw, "cht_")) return { ok: false, reason: "unknown" };
    const hash = hashToken(raw);
    const trx = currentTrx();
    const rows = (await trx
        .from("composer_handoff_tokens")
        .where("token_hash", hash)
        .where("tenant_id", String(tenantId))
        .whereNull("consumed_at")
        .where("expires_at", ">", DateTime.utc().toSQL()!)
        .update({ consumed_at: DateTime.utc().toSQL(), consumed_ip: ip.slice(0, 64) })
        .returning(["user_id", "page"])) as Array<{ user_id: number | string; page: string }>;
    const row = rows[0];
    if (row) return { ok: true, userId: Number(row.user_id), page: row.page };
    const exists = await ComposerHandoffToken.query().where("token_hash", hash).where("tenant_id", String(tenantId)).first();
    return { ok: false, reason: exists ? "spent" : "unknown" };
}
