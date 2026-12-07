import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";

import type { OauthSecurityEventName } from "#services/ai/audit_names";
import { trackMcpWrite } from "#services/ai/request_log";

/**
 * The global security log of the MCP surface (`docs/mcp.md` §3.4 `oauth_security_events`, §4.9.6):
 * rejected assertions and introspections, token reuse, consent denials, client fetch failures, new
 * DCR clients and personal tokens, revocations. Written on `postgres_admin` only (the runtime role has
 * no grant on the table), always after the response or after the caller's commit, so a request never
 * waits for a second pool connection while it holds its transaction.
 *
 * Rejections are attacker-driven, so each `(event, reason)` pair writes at most
 * {@link SECURITY_EVENTS_PER_MINUTE} rows a minute per process; the Prometheus counters still see every
 * one.
 */

export const SECURITY_EVENTS_PER_MINUTE = 30;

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

const windows = new Map<string, { startedAt: number; count: number }>();

/** Whether one more `(event, reason)` row fits this minute's window. */
function withinBudget(key: string, now = Date.now()): boolean {
    const window = windows.get(key);
    if (!window || now - window.startedAt >= 60_000) {
        windows.set(key, { startedAt: now, count: 1 });
        return true;
    }
    window.count += 1;
    return window.count <= SECURITY_EVENTS_PER_MINUTE;
}

/** Forgets the throttle windows (tests). */
export function resetSecurityEventThrottle(): void {
    windows.clear();
}

/** A syntactically valid IP for the `inet` column, else `null`. */
function inet(ip: string | null | undefined): string | null {
    if (!ip) return null;
    const bare = ip.startsWith("::ffff:") ? ip.slice("::ffff:".length) : ip;
    return /^[0-9a-fA-F:.]{2,45}$/.test(bare) ? bare : null;
}

function insert(input: SecurityEventInput): Promise<unknown> {
    return db
        .connection("postgres_admin")
        .table("oauth_security_events")
        .insert({
            event: input.event,
            reason: input.reason?.slice(0, 48) ?? null,
            tenant_id: input.tenantId ?? null,
            grant_id: input.grantId ?? null,
            client_id: input.clientId ?? null,
            account_id: input.accountId ?? null,
            ip: inet(input.ip),
            detail: JSON.stringify(input.detail ?? {}),
        });
}

/**
 * Records a security event after the current request moves on (throttled per `(event, reason)`).
 * With `after`, the write waits for that transaction to commit and is dropped if it rolls back, so a
 * revocation that never happened leaves no event.
 */
export function recordSecurityEvent(input: SecurityEventInput, after?: QueryClientContract): void {
    if (!withinBudget(`${input.event}:${input.reason ?? ""}`)) return;
    const trx = after as TransactionClientContract | undefined;
    if (trx?.isTransaction && typeof trx.after === "function" && !trx.isCompleted) {
        trx.after("commit", () => trackMcpWrite("oauth_security_events", () => insert(input)));
        return;
    }
    trackMcpWrite("oauth_security_events", () => insert(input));
}
