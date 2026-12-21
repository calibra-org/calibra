import logger from "@adonisjs/core/services/logger";
import transmit from "@adonisjs/transmit/services/main";

import { onCommit } from "#services/cache_invalidation";
import { ephemeralStore } from "#services/ephemeral_store";
import { maybeTenantContext } from "#services/tenant_context";

/**
 * Live updates of one ticket (`docs/support.md` §2 "Live updates"): the Transmit channel
 * `support-tickets/:tenantId/:ticketId` carries a nudge (the client refetches; the API stays the
 * source), and typing heartbeats live in the ephemeral store (Redis in every real environment) with
 * a short TTL. The console's own presence (viewing / typing) writes the operator key; the shop reads
 * it as «کارشناس در حال نوشتن…».
 */

/** How long a typing heartbeat counts (the client beats every few seconds while typing). */
export const TYPING_TTL_SECONDS = 8;

/** How long an operator presence heartbeat counts (`docs/support.md` §3 "Collision handling"). */
export const OPERATOR_PRESENCE_TTL_SECONDS = 45;

export function ticketChannel(tenantId: bigint | number | string, ticketId: bigint | number | string): string {
    return `support-tickets/${tenantId}/${ticketId}`;
}

/** The nudge a subscriber gets: refetch the thread (and, for `typing`, the typing state). */
export interface TicketPushEvent {
    type: "changed" | "typing" | "read";
}

/**
 * Nudges the ticket's subscribers once the current transaction commits (at once outside one), so a
 * refetch never races an uncommitted write and a rolled-back write nudges nobody.
 */
export function nudgeTicket(
    ticketId: bigint | number,
    type: TicketPushEvent["type"] = "changed",
    tenantId?: bigint | number,
): void {
    const tenant = tenantId ?? maybeTenantContext()?.tenantId;
    if (tenant === undefined) return;
    const channel = ticketChannel(tenant, ticketId);
    onCommit(() => {
        try {
            transmit.broadcast(channel, { type } satisfies TicketPushEvent as never);
        } catch (error) {
            logger.warn({ err: error, channel }, "support ticket nudge failed");
        }
    }, maybeTenantContext()?.trx);
}

function memberTypingKey(tenantId: bigint | number, ticketId: number): string {
    return `support:typing:${tenantId}:${ticketId}:member`;
}

function operatorPresenceKey(tenantId: bigint | number, ticketId: number): string {
    return `support:presence:${tenantId}:${ticketId}:operator`;
}

/** A shop member is typing on the ticket (read by the console). */
export async function markMemberTyping(
    tenantId: bigint | number,
    ticketId: number,
    member: { userId: number; name: string | null },
): Promise<void> {
    await ephemeralStore.put(
        memberTypingKey(tenantId, ticketId),
        JSON.stringify({ user_id: member.userId, name: member.name, at: new Date().toISOString() }),
        TYPING_TTL_SECONDS,
    );
}

/** Who of the shop is typing, or `null`. */
export async function memberTyping(
    tenantId: bigint | number,
    ticketId: number,
): Promise<{ user_id: number; name: string | null } | null> {
    const raw = await ephemeralStore.peek(memberTypingKey(tenantId, ticketId));
    if (!raw) return null;
    try {
        return JSON.parse(raw) as { user_id: number; name: string | null };
    } catch {
        return null;
    }
}

/** An operator's presence on a ticket (written by the console's heartbeat). */
export interface OperatorPresence {
    platform_user_id: number;
    first_name: string | null;
    state: "viewing" | "typing";
    /** Which draft is being typed; an internal note is never shown to the shop as typing. */
    visibility?: "public" | "internal";
}

export async function setOperatorPresence(
    tenantId: bigint | number,
    ticketId: number,
    presence: OperatorPresence,
): Promise<void> {
    await ephemeralStore.put(operatorPresenceKey(tenantId, ticketId), JSON.stringify(presence), OPERATOR_PRESENCE_TTL_SECONDS);
}

/** The operator on the ticket right now, if any. */
export async function operatorPresence(tenantId: bigint | number, ticketId: number): Promise<OperatorPresence | null> {
    const raw = await ephemeralStore.peek(operatorPresenceKey(tenantId, ticketId));
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as OperatorPresence;
        return parsed.state === "typing" || parsed.state === "viewing" ? parsed : null;
    } catch {
        return null;
    }
}

function consolePresenceKey(tenantId: bigint | number, ticketId: number): string {
    return `support:presence:${tenantId}:${ticketId}:console`;
}

/** One operator on one ticket, as the console shows it (a viewer dot, «مریم در حال نوشتن…»). */
export interface ConsolePresence extends OperatorPresence {
    at: string;
}

function liveEntries(raw: string | null, now: number): ConsolePresence[] {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as ConsolePresence[];
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (entry) =>
                entry &&
                (entry.state === "viewing" || entry.state === "typing") &&
                now - Date.parse(entry.at) < OPERATOR_PRESENCE_TTL_SECONDS * 1000,
        );
    } catch {
        return [];
    }
}

/**
 * The console's presence heartbeat (`docs/support.md` §3 "Collision handling", every 15 s): keeps
 * every operator on the ticket in one short-lived entry (each beat refreshes its own row and drops
 * rows older than the TTL), and mirrors a typist of a PUBLIC draft into the single key the shop reads
 * as «کارشناس در حال نوشتن…» (someone writing an internal note counts as viewing there). A lost race between two beats drops one row for one beat, which the next
 * beat restores. Returns everyone on the ticket after this beat.
 */
export async function beatConsolePresence(
    tenantId: bigint | number,
    ticketId: number,
    presence: OperatorPresence,
): Promise<ConsolePresence[]> {
    const now = Date.now();
    const key = consolePresenceKey(tenantId, ticketId);
    const others = liveEntries(await ephemeralStore.peek(key), now).filter(
        (entry) => entry.platform_user_id !== presence.platform_user_id,
    );
    const entries = [...others, { ...presence, at: new Date(now).toISOString() }];
    await ephemeralStore.put(key, JSON.stringify(entries), OPERATOR_PRESENCE_TTL_SECONDS);
    const typist = entries.find((entry) => entry.state === "typing" && entry.visibility !== "internal");
    if (typist) {
        await setOperatorPresence(tenantId, ticketId, {
            platform_user_id: typist.platform_user_id,
            first_name: typist.first_name,
            state: "typing",
        });
        if (presence.state === "typing" && presence.visibility !== "internal") nudgeTicket(ticketId, "typing", tenantId);
    } else {
        await setOperatorPresence(tenantId, ticketId, {
            platform_user_id: presence.platform_user_id,
            first_name: presence.first_name,
            state: "viewing",
        });
    }
    return entries;
}

/** Operators on a ticket right now. */
export async function consolePresence(tenantId: bigint | number, ticketId: number): Promise<ConsolePresence[]> {
    return liveEntries(await ephemeralStore.peek(consolePresenceKey(tenantId, ticketId)), Date.now());
}
