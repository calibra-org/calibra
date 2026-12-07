import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";

import type { OauthSecurityEventName } from "#services/ai/audit_names";

/**
 * Writes `oauth_security_events` rows for the authorization server (`docs/mcp.md` §3.4, §4.1): code
 * and refresh reuse, grace-window reuse from a new place, denied consents, failed CIMD fetches, DCR
 * registrations and new personal tokens. Grant revocations themselves are written by the
 * grant-revocation listener (`#services/ai/grant_revocation`), not here.
 *
 * The table is global and readable only on `postgres_admin`. A tenant request must never wait for a
 * second pool connection while it holds its transaction, so every write is fired after the caller
 * moves on and tracked in a pending set ({@link flushSecurityEvents} drains it on shutdown and in
 * tests). A failed write is logged, never thrown: a side channel never fails the request.
 */

export interface SecurityEventInput {
    event: OauthSecurityEventName;
    reason?: string | null;
    tenantId?: number | null;
    grantId?: number | null;
    clientId?: number | null;
    accountId?: number | null;
    ip?: string | null;
    detail?: Record<string, unknown>;
}

const pending = new Set<Promise<void>>();

function inet(ip: string | null | undefined): string | null {
    if (!ip) return null;
    return /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null;
}

async function write(input: SecurityEventInput): Promise<void> {
    try {
        await db
            .connection("postgres_admin")
            .table("oauth_security_events")
            .insert({
                event: input.event,
                reason: input.reason ?? null,
                tenant_id: input.tenantId ?? null,
                grant_id: input.grantId ?? null,
                client_id: input.clientId ?? null,
                account_id: input.accountId ?? null,
                ip: inet(input.ip),
                detail: JSON.stringify(input.detail ?? {}),
            });
    } catch (error) {
        logger.warn({ err: error, event: input.event }, "oauth_security_event_write_failed");
    }
}

/** Records one security event in the background. */
export function recordSecurityEvent(input: SecurityEventInput): void {
    const task = write(input).finally(() => {
        pending.delete(task);
    });
    pending.add(task);
}

/** Waits for every security event still being written. */
export async function flushSecurityEvents(): Promise<void> {
    while (pending.size > 0) await Promise.all([...pending]);
}
