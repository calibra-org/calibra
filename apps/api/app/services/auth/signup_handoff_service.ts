import { DateTime } from "luxon";
import { createHash } from "node:crypto";

import SignupHandoffToken from "#models/signup_handoff_token";
import { SIGNUP_HANDOFF_PREFIX } from "#services/platform/signup_service";
import { currentTrx } from "#services/tenant_context";

/**
 * The consuming side of the signup handoff (P8.5, E6). `signup_service` mints a one-time `sgh_`
 * code inside the provisioning transaction; the new shop's admin host exchanges it here,
 * server-side, for a normal owner session. Only the sha256 is stored.
 */

/** A raw code must look like one of ours (`sgh_` + 43 base64url chars) before it reaches the database. */
export function looksLikeSignupHandoff(raw: unknown): raw is string {
    return (
        typeof raw === "string" &&
        raw.length === SIGNUP_HANDOFF_PREFIX.length + 43 &&
        raw.startsWith(SIGNUP_HANDOFF_PREFIX) &&
        /^[A-Za-z0-9_-]+$/.test(raw.slice(SIGNUP_HANDOFF_PREFIX.length))
    );
}

export function hashSignupHandoff(raw: string): string {
    return createHash("sha256").update(raw, "utf8").digest("hex");
}

export type SignupHandoffResult = { ok: true; userId: number } | { ok: false; reason: "unknown" | "spent" };

/**
 * Consumes a code atomically: one conditional `UPDATE … WHERE consumed_at IS NULL AND expires_at >
 * now() RETURNING` on the tenant request transaction, so two racing exchanges cannot both win. A code
 * minted for another shop is invisible under RLS and the explicit tenant filter (`unknown`); a code
 * that exists here but is spent or past its 120 seconds is `spent`.
 */
export async function consumeSignupHandoff(raw: unknown, tenantId: bigint, ip: string): Promise<SignupHandoffResult> {
    if (!looksLikeSignupHandoff(raw)) return { ok: false, reason: "unknown" };
    const hash = hashSignupHandoff(raw);
    const trx = currentTrx();
    const now = DateTime.utc().toSQL()!;
    const rows = (await trx
        .from("signup_handoff_tokens")
        .where("token_hash", hash)
        .where("tenant_id", String(tenantId))
        .whereNull("consumed_at")
        .where("expires_at", ">", now)
        .update({ consumed_at: now, consumed_ip: ip.slice(0, 64) })
        .returning(["user_id"])) as Array<{ user_id: number | string }>;
    const row = rows[0];
    if (row) return { ok: true, userId: Number(row.user_id) };
    const exists = await SignupHandoffToken.query().where("token_hash", hash).where("tenant_id", String(tenantId)).first();
    return { ok: false, reason: exists ? "spent" : "unknown" };
}

/** A `Sec-Purpose: prefetch` / `Purpose: prefetch` request (link previews, speculative loads). */
export function isPrefetchRequest(header: (name: string) => string | undefined | null): boolean {
    const purpose = `${header("sec-purpose") ?? ""} ${header("purpose") ?? ""} ${header("x-purpose") ?? ""}`.toLowerCase();
    return /\b(prefetch|preview|prerender)\b/.test(purpose);
}
