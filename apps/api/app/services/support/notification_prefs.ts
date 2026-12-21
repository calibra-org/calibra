import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * A shop member's Support notification switches (`docs/support.md` §2 "Notifications for the
 * requester"): one per channel, all on when the member never touched them (no row). Stored in
 * `support_notification_prefs` (tenant-scoped, FORCE RLS). The per-ticket mute is a participant's
 * `notify_muted`; both are read by `ticket_notifier` before each channel.
 */

export const SUPPORT_CHANNELS = ["in_app", "email", "sms"] as const;
export type SupportChannel = (typeof SUPPORT_CHANNELS)[number];
export type SupportPrefs = Record<SupportChannel, boolean>;

export const DEFAULT_SUPPORT_PREFS: Readonly<SupportPrefs> = { in_app: true, email: true, sms: true };

interface PrefRow {
    user_id: number | string;
    in_app: boolean;
    email: boolean;
    sms: boolean;
}

const pick = (row: PrefRow | null | undefined): SupportPrefs =>
    row ? { in_app: row.in_app, email: row.email, sms: row.sms } : { ...DEFAULT_SUPPORT_PREFS };

/** The caller's switches, in the request's shop. */
export async function readPrefs(userId: number): Promise<SupportPrefs> {
    const row = (await currentTrx()
        .from("support_notification_prefs")
        .where("tenant_id", String(currentTenantId()))
        .where("user_id", userId)
        .select("user_id", "in_app", "email", "sms")
        .first()) as PrefRow | null;
    return pick(row);
}

/**
 * Writes the switches given in `patch`. A value equal to the stored one writes nothing (the backend
 * half of settle-then-persist); answers the result and whether anything changed.
 */
export async function updatePrefs(
    userId: number,
    patch: Partial<SupportPrefs>,
): Promise<{ prefs: SupportPrefs; changed: boolean }> {
    const current = await readPrefs(userId);
    const next: SupportPrefs = { ...current };
    for (const channel of SUPPORT_CHANNELS) {
        const value = patch[channel];
        if (typeof value === "boolean") next[channel] = value;
    }
    const changed = SUPPORT_CHANNELS.some((channel) => next[channel] !== current[channel]);
    if (!changed) return { prefs: current, changed: false };
    await currentTrx().rawQuery(
        `INSERT INTO support_notification_prefs (tenant_id, user_id, in_app, email, sms, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, now(), now())
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET in_app = EXCLUDED.in_app, email = EXCLUDED.email,
             sms = EXCLUDED.sms, updated_at = now()`,
        [String(currentTenantId()), userId, next.in_app, next.email, next.sms],
    );
    return { prefs: next, changed: true };
}

/** Of `userIds`, the ones who keep `channel` on in shop `tenantId`. */
export async function withChannelOn(
    client: QueryClientContract,
    tenantId: number,
    userIds: readonly number[],
    channel: SupportChannel,
): Promise<Set<number>> {
    const wanted = new Set(userIds);
    if (wanted.size === 0) return wanted;
    const off = (await client
        .from("support_notification_prefs")
        .where("tenant_id", tenantId)
        .whereIn("user_id", [...wanted])
        .where(channel, false)
        .select("user_id")) as Array<{ user_id: number | string }>;
    for (const row of off) wanted.delete(Number(row.user_id));
    return wanted;
}
