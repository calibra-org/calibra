import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { MEMBER_ROLES } from "#authz/roles";
import { PlatformError } from "#exceptions/platform_error";
import Account from "#models/account";
import User from "#models/user";
import { impersonationAbilities } from "#services/auth/impersonation";
import { adminOrigin, adminShopUrl } from "#services/platform/admin_url";
import { PlatformAudit } from "#services/platform/platform_audit";
import type { Operator } from "#services/support/console_ticket_service";
import { admin, withTicket } from "#services/support/operator_context";

/**
 * The ticket-scoped "log in as" (`docs/support.md` §2 step 9): the requester's temporary-access consent
 * is the gate, not a UI hint. The console may sign in as the ticket's requester only while
 * `access_granted_until` is in the future (read with the ticket row locked), the token lives
 * `min(30 minutes, access_granted_until)`, and it carries a `support_ticket:<id>` ability so revoking the
 * grant (or its lapse) deletes it at once. The tenant page's general "log in as" stays a separate,
 * audited operator power and is not governed by this consent.
 */

const TOKEN_MINUTES = 30;
const TICKET_PREFIX = "support_ticket:";

/** The ability that ties an impersonation token to one ticket's access grant. */
export function supportTicketAbility(ticketId: number): string {
    return `${TICKET_PREFIX}${ticketId}`;
}

/** Seconds a ticket-scoped token may live: the shorter of 30 minutes and the grant's remaining time. */
export function ticketTokenSeconds(grantedUntil: Date, now: Date = new Date()): number {
    const remaining = Math.floor((grantedUntil.getTime() - now.getTime()) / 1000);
    return Math.max(0, Math.min(TOKEN_MINUTES * 60, remaining));
}

/**
 * Deletes every impersonation token minted under ticket `ticketId`'s access grant. The token table is
 * global, so this runs on the admin connection, after `trx` commits when one is given (a request never
 * waits for a second pool connection while it holds its own).
 */
export async function revokeTicketImpersonation(ticketId: number, trx?: TransactionClientContract): Promise<void> {
    const run = async () => {
        await admin()
            .from("account_access_tokens")
            .whereRaw("position(? in abilities) > 0", [JSON.stringify(supportTicketAbility(ticketId))])
            .delete();
    };
    if (trx) trx.after("commit", run);
    else await run();
}

/** The grant the console opens in a new tab (same shape as the tenant page's `ImpersonationGrant`). */
export interface TicketImpersonationGrant {
    token: { type: "bearer"; value: string; expires_at: string | null };
    admin_url: string;
    impersonate_url: string;
}

/**
 * Mints a token on the requester's account for ticket `ticketId`. 403 `E_SUPPORT_ACCESS_NOT_GRANTED`
 * without a live grant; 404 `E_NO_TARGET` when the requester is no longer a live member.
 */
export async function impersonateForTicket(
    ctx: HttpContext,
    operator: Operator,
    ticketId: number,
): Promise<TicketImpersonationGrant> {
    const minted = await withTicket(
        ctx,
        ticketId,
        async (ticket, trx) => {
            const until = ticket.accessGrantedUntil?.toJSDate() ?? null;
            const seconds = until ? ticketTokenSeconds(until) : 0;
            if (!until || seconds <= 0) {
                throw new PlatformError(403, "E_SUPPORT_ACCESS_NOT_GRANTED", "The requester has not granted access");
            }
            const tenantId = Number(ticket.tenantId);
            const requesterId = ticket.requesterUserId === null ? null : Number(ticket.requesterUserId);
            const target =
                requesterId === null
                    ? null
                    : ((await User.query({ client: trx })
                          .where("tenant_id", String(tenantId))
                          .where("id", requesterId)
                          .whereIn("role", [...MEMBER_ROLES])
                          .whereNull("deleted_at")
                          .first()) as User | null);
            const account = target?.accountId ? await Account.find(target.accountId, { client: trx }) : null;
            if (!target || !account || account.deactivatedAt) {
                throw new PlatformError(404, "E_NO_TARGET", "The requester can no longer be signed in as");
            }
            const token = await Account.accessTokens.create(
                account,
                [...impersonationAbilities(operator.id, tenantId), supportTicketAbility(ticketId)],
                { expiresIn: seconds },
            );
            const reason = `support ticket #${ticket.number}`;
            await trx.table("tenant_impersonation_events").insert({
                platform_user_id: operator.id,
                tenant_id: tenantId,
                target_user_id: Number(target.id),
                reason,
                ip_address: ctx.request.ip(),
                started_at: DateTime.utc().toSQL()!,
            });
            const shop = (await trx.from("tenants").where("id", tenantId).select("slug").first()) as { slug: string } | null;
            return { token, tenantId, targetId: Number(target.id), reason, slug: String(shop?.slug ?? "") };
        },
        { lock: true },
    );
    await PlatformAudit.record(ctx, {
        action: "support.ticket.impersonate",
        entityKind: "support_ticket",
        entityId: ticketId,
        tenantId: minted.tenantId,
        payload: { target_user_id: minted.targetId, reason: minted.reason },
    });
    return {
        token: {
            type: "bearer",
            value: minted.token.value!.release(),
            expires_at: minted.token.expiresAt?.toISOString() ?? null,
        },
        admin_url: adminShopUrl(minted.slug),
        impersonate_url: `${adminOrigin()}/api/impersonate`,
    };
}
