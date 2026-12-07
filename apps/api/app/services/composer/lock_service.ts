import { DateTime } from "luxon";

import ComposerLock from "#models/composer_lock";
import type ComposerSession from "#models/composer_session";
import User from "#models/user";
import { actorLabel, ActorDirectory } from "#services/members/actor_directory";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The soft edit lock (one per tenant × template). The holder heartbeats every 20 seconds; a lock
 * whose heartbeat is older than 60 seconds is free. A second editor gets the holder's name and opens
 * read-only; taking over moves the lock (the previous holder learns on its next heartbeat or save).
 * Every write re-checks the lock under `SELECT … FOR UPDATE` in its own request transaction.
 */
export const LOCK_TTL_SECONDS = 60;

/** A tab id is a UUID the editor generates per browser tab. */
export const TAB_ID = /^(?!0{8}-0{4}-0{4}-0{4}-0{12}$)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface LockHolder {
    user_id: number;
    name: string;
    since: string;
}

/**
 * What an editor should call a person: the display name, else the local part of their email. A
 * membership row has no email, so the account's comes from `ActorDirectory.attach` (`$extras`) when a
 * caller stamped it; the display name is mirrored from the account onto the row.
 */
export function personName(
    user: (Pick<User, "displayName" | "email"> & { $extras?: Record<string, unknown> }) | null | undefined,
): string {
    if (!user) return "";
    const label = actorLabel({ displayName: user.displayName, email: user.email, $extras: user.$extras ?? {} } as never) ?? "";
    return label.includes("@") ? (label.split("@")[0] ?? "") : label;
}

export function isLive(lock: ComposerLock, now = DateTime.utc()): boolean {
    return now.diff(lock.heartbeatAt, "seconds").seconds < LOCK_TTL_SECONDS;
}

export function isOwn(lock: ComposerLock, session: ComposerSession, tabId: string): boolean {
    return Number(lock.sessionId) === Number(session.id) && lock.tabId === tabId;
}

async function holderOf(lock: ComposerLock): Promise<LockHolder> {
    const user = await User.find(lock.userId);
    await ActorDirectory.attachUsers([user]);
    return { user_id: Number(lock.userId), name: personName(user), since: lock.acquiredAt.toISO()! };
}

/** The tab id of a lock row nobody holds yet (never equal to a real editor tab). */
const NOBODY_TAB = "00000000-0000-0000-0000-000000000000";

/** The lock row of a template, row-locked for the rest of the request (created free if missing). */
export async function lockRow(template: string, session: ComposerSession): Promise<ComposerLock> {
    const trx = currentTrx();
    const past = DateTime.utc()
        .minus({ seconds: LOCK_TTL_SECONDS * 2 })
        .toSQL()!;
    await trx
        .table("composer_locks")
        .insert({
            tenant_id: String(session.tenantId),
            template_key: template,
            session_id: String(session.id),
            user_id: String(session.userId),
            tab_id: NOBODY_TAB,
            acquired_at: past,
            heartbeat_at: past,
        })
        .onConflict(["tenant_id", "template_key"])
        .ignore();
    return ComposerLock.query()
        .where("template_key", template)
        .where("tenant_id", String(session.tenantId))
        .forUpdate()
        .firstOrFail();
}

export type LockOutcome = { ok: true; lock: ComposerLock } | { ok: false; holder: LockHolder };

/** Acquire (or refresh our own) lock; refused while another tab or person holds it live. */
export async function acquireLock(template: string, session: ComposerSession, tabId: string): Promise<LockOutcome> {
    const lock = await lockRow(template, session);
    const now = DateTime.utc();
    if (isLive(lock, now) && !isOwn(lock, session, tabId)) return { ok: false, holder: await holderOf(lock) };
    if (!isOwn(lock, session, tabId) || !isLive(lock, now)) {
        lock.sessionId = session.id;
        lock.userId = session.userId;
        lock.tabId = tabId;
        lock.acquiredAt = now;
        lock.takenOverFromUserId = null;
        lock.takenOverAt = null;
    }
    lock.heartbeatAt = now;
    await lock.save();
    return { ok: true, lock };
}

export type HeldOutcome = { ok: true; lock: ComposerLock } | { ok: false; lost: LockHolder | null };

/**
 * Asserts this tab holds the lock (used by heartbeat and every write). `lost` carries who holds it
 * now (a takeover) or `null` when nobody does (expired: the editor simply re-acquires).
 */
export async function assertLockHeld(template: string, session: ComposerSession, tabId: string): Promise<HeldOutcome> {
    const lock = await lockRow(template, session);
    if (isOwn(lock, session, tabId)) {
        if (!isLive(lock)) {
            lock.heartbeatAt = DateTime.utc();
            await lock.save();
        }
        return { ok: true, lock };
    }
    return { ok: false, lost: isLive(lock) ? await holderOf(lock) : null };
}

/** Moves the lock to this tab, whoever holds it. Returns the previous live holder (for the audit). */
export async function takeOverLock(
    template: string,
    session: ComposerSession,
    tabId: string,
): Promise<{ lock: ComposerLock; previous: LockHolder | null }> {
    const lock = await lockRow(template, session);
    const now = DateTime.utc();
    const previous = isLive(lock, now) && !isOwn(lock, session, tabId) ? await holderOf(lock) : null;
    if (previous) {
        lock.takenOverFromUserId = lock.userId;
        lock.takenOverAt = now;
    }
    lock.sessionId = session.id;
    lock.userId = session.userId;
    lock.tabId = tabId;
    lock.acquiredAt = now;
    lock.heartbeatAt = now;
    await lock.save();
    return { lock, previous };
}

/** Releases the lock when this tab holds it (exit / page hide); a no-op otherwise. */
export async function releaseLock(template: string, session: ComposerSession, tabId: string): Promise<boolean> {
    const lock = await lockRow(template, session);
    if (!isOwn(lock, session, tabId)) return false;
    lock.heartbeatAt = DateTime.utc().minus({ seconds: LOCK_TTL_SECONDS * 2 });
    await lock.save();
    return true;
}

/** The lock as the editor sees it. */
export async function lockView(lock: ComposerLock, session: ComposerSession, tabId: string | null) {
    const live = isLive(lock);
    return {
        held_by_me: live && tabId !== null && isOwn(lock, session, tabId),
        holder: live ? await holderOf(lock) : null,
        heartbeat_at: lock.heartbeatAt.toISO()!,
        expires_in: Math.max(0, LOCK_TTL_SECONDS - Math.floor(DateTime.utc().diff(lock.heartbeatAt, "seconds").seconds)),
    };
}

/**
 * Who is editing the template live right now, or `null` (`docs/mcp.md` §4.7): an AI app's draft
 * write never races a person in the editor. Reads the lock row `FOR UPDATE` (without creating it), so
 * the check and the draft write that follows it serialize with the editor's own lock writes.
 */
export async function liveLockHolder(template: string): Promise<LockHolder | null> {
    const lock = await ComposerLock.query()
        .where("template_key", template)
        .where("tenant_id", String(currentTenantId()))
        .forUpdate()
        .first();
    if (!lock || lock.tabId === NOBODY_TAB || !isLive(lock)) return null;
    return holderOf(lock);
}
