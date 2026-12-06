import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { createHash } from "node:crypto";

import { SIGNUP_HANDOFF_PREFIX } from "#services/platform/signup_service";

/**
 * The consuming side of the signup handoff (P8.5, E6). `signup_service` mints a one-time `sgh_`
 * code inside the provisioning transaction; the admin's `/api/signup-handoff` route exchanges it
 * server-side through the staff route for a normal account session. Only the sha256 is stored.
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

export type SignupHandoffResult = { ok: true; tenantId: number; userId: number } | { ok: false; reason: "unknown" | "spent" };

/**
 * Consumes a code atomically on `postgres_admin`: one conditional `UPDATE … WHERE consumed_at IS
 * NULL AND expires_at > now() RETURNING`, so two racing exchanges cannot both win. The staff handoff
 * is tenant-less (`POST /api/v1/staff/auth/handoff/exchange`, `docs/multi-workspace.md` §5.1): the
 * code itself names the shop and the membership. A code that exists but is spent or past its 120
 * seconds is `spent`; anything else is `unknown`.
 */
export async function consumeSignupHandoff(raw: unknown, ip: string): Promise<SignupHandoffResult> {
    if (!looksLikeSignupHandoff(raw)) return { ok: false, reason: "unknown" };
    const hash = hashSignupHandoff(raw);
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const rows = (await admin
        .from("signup_handoff_tokens")
        .where("token_hash", hash)
        .whereNull("consumed_at")
        .where("expires_at", ">", now)
        .update({ consumed_at: now, consumed_ip: ip.slice(0, 64) })
        .returning(["tenant_id", "user_id"])) as Array<{ tenant_id: number | string; user_id: number | string }>;
    const row = rows[0];
    if (row) return { ok: true, tenantId: Number(row.tenant_id), userId: Number(row.user_id) };
    const exists = await admin.from("signup_handoff_tokens").where("token_hash", hash).select("id").first();
    return { ok: false, reason: exists ? "spent" : "unknown" };
}

/** A `Sec-Purpose: prefetch` / `Purpose: prefetch` request (link previews, speculative loads). */
export function isPrefetchRequest(header: (name: string) => string | undefined | null): boolean {
    const purpose = `${header("sec-purpose") ?? ""} ${header("purpose") ?? ""} ${header("x-purpose") ?? ""}`.toLowerCase();
    return /\b(prefetch|preview|prerender)\b/.test(purpose);
}
