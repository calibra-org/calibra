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
