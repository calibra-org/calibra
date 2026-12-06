import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import ComposerSession from "#models/composer_session";
import { hashToken, looksLikeToken, mintToken, sha256 } from "#services/composer/tokens";

/**
 * Editor sessions (the shop-side `__Host-raayti_editor` cookie holds the raw `ces_` token). A
 * session dies 60 minutes after its last request (rolling) and 8 hours after it started, whichever
 * comes first, or when revoked (exit, logout, password change, owner removed). `last_seen_at` is written at
 * most once a minute.
 */
export const SESSION_IDLE_MINUTES = 60;
export const SESSION_ABSOLUTE_HOURS = 8;
const TOUCH_THROTTLE_SECONDS = 60;

export type RevokeReason = "exit" | "logout" | "password" | "user_disabled" | "member_removed" | "role_changed";

/** Starts a session for `userId` in the request's tenant; returns the raw token (shown once). */
export async function createSession(
    userId: number,
    templateKey: string,
    userAgent: string | undefined,
): Promise<{ token: string; session: ComposerSession }> {
    const token = mintToken("ces_");
    const now = DateTime.utc();
    const session = await ComposerSession.create({
        userId,
        templateKey,
        tokenHash: hashToken(token),
        createdAt: now,
        lastSeenAt: now,
        idleExpiresAt: now.plus({ minutes: SESSION_IDLE_MINUTES }),
        absoluteExpiresAt: now.plus({ hours: SESSION_ABSOLUTE_HOURS }),
        userAgentHash: userAgent ? sha256(userAgent) : null,
    });
    return { token, session };
}

/** The live session a raw token names in the request's tenant (RLS), or `null`. */
export async function findLiveSession(raw: unknown, tenantId: bigint): Promise<ComposerSession | null> {
    if (!looksLikeToken(raw, "ces_")) return null;
    const session = await ComposerSession.query()
        .where("token_hash", hashToken(raw))
        .where("tenant_id", String(tenantId))
        .first();
    if (!session || session.revokedAt) return null;
    const now = DateTime.utc();
    if (session.idleExpiresAt <= now || session.absoluteExpiresAt <= now) return null;
    return session;
}

/** Rolls the idle expiry (throttled to one write a minute). */
export async function touchSession(session: ComposerSession): Promise<void> {
    const now = DateTime.utc();
    if (now.diff(session.lastSeenAt, "seconds").seconds < TOUCH_THROTTLE_SECONDS) return;
    session.lastSeenAt = now;
    session.idleExpiresAt = now.plus({ minutes: SESSION_IDLE_MINUTES });
    await session.save();
}

/** When the session cookie should expire: the earlier of the idle and the absolute expiry. */
export function sessionExpiresAt(session: ComposerSession): DateTime {
    return session.idleExpiresAt < session.absoluteExpiresAt ? session.idleExpiresAt : session.absoluteExpiresAt;
}

/** Revokes one session (request transaction: commits with a successful response). */
export async function revokeSession(session: ComposerSession, reason: RevokeReason): Promise<void> {
    session.revokedAt = DateTime.utc();
    session.revokedReason = reason;
    await session.save();
}

/**
 * Revokes every live session of a user, committed immediately on the admin connection (scoped to
 * the tenant explicitly). Used on refusal paths whose request transaction rolls back (a 403 must
 * still kill the session).
 */
export async function revokeUserSessions(
    tenantId: bigint | number,
    userId: bigint | number,
    reason: RevokeReason,
): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL();
    const sessions = admin
        .from("composer_sessions")
        .where("tenant_id", String(tenantId))
        .where("user_id", String(userId))
        .whereNull("revoked_at");
    const ids = (await sessions.clone().select("id")).map((row: { id: number }) => row.id);
    if (ids.length === 0) return;
    await admin.from("composer_sessions").whereIn("id", ids).update({ revoked_at: now, revoked_reason: reason });
    await admin.from("composer_locks").whereIn("session_id", ids).delete();
}

/**
 * Revokes every live session of a membership **on the caller's transaction** (scoped to the tenant
 * explicitly), together with its locks and unspent handoff codes. Removal, demotion and leave
 * (`MembershipService`) use it so the revoke commits or rolls back with the membership change: a
 * removal whose revoke fails is aborted, and a removal that rolls back leaves the editor running.
 * Refusal paths keep {@link revokeUserSessions}, which commits on its own.
 */
export async function revokeUserSessionsInTrx(
    trx: TransactionClientContract,
    tenantId: bigint | number,
    userId: bigint | number,
    reason: RevokeReason,
): Promise<number> {
    const now = DateTime.utc().toSQL();
    const ids = (
        await trx
            .from("composer_sessions")
            .where("tenant_id", String(tenantId))
            .where("user_id", String(userId))
            .whereNull("revoked_at")
            .select("id")
    ).map((row: { id: number }) => row.id);
    if (ids.length > 0) {
        await trx
            .from("composer_sessions")
            .where("tenant_id", String(tenantId))
            .whereIn("id", ids)
            .update({ revoked_at: now, revoked_reason: reason });
        await trx.from("composer_locks").where("tenant_id", String(tenantId)).whereIn("session_id", ids).delete();
    }
    await trx
        .from("composer_handoff_tokens")
        .where("tenant_id", String(tenantId))
        .where("user_id", String(userId))
        .whereNull("consumed_at")
        .update({ consumed_at: now });
    return ids.length;
}
