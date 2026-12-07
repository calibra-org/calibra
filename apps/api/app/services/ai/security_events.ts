import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";

import type { OauthSecurityEventName } from "#services/ai/audit_names";
import { trackMcpWrite } from "#services/ai/request_log";
import { ipBucket } from "#services/net/ip_bucket";

/**
 * The global security log of the MCP surface (`docs/mcp.md` §3.4 `oauth_security_events`, §4.9.6):
 * rejected assertions and introspections, token reuse, consent denials, client fetch failures, new
 * DCR clients and personal tokens, revocations. Written on `postgres_admin` only (the runtime role has
 * no grant on the table), always after the response or after the caller's commit, so a request never
 * waits for a second pool connection while it holds its transaction.
 *
 * Only the cheap, attacker-driven rejections ({@link THROTTLED_SECURITY_EVENTS}) are throttled: at most
 * {@link SECURITY_EVENTS_PER_MINUTE} rows a minute per `(event, reason, source IP /64)` and
 * {@link SECURITY_EVENTS_GLOBAL_PER_MINUTE} per `event` per process; the Prometheus counters still see
 * every one. Lifecycle and detection events that follow the server's own state change (revocations,
 * token reuse, new clients and tokens) are always written, so a flood of rejections can never hide
 * them and a bulk revocation logs every grant (§3.5).
 */

export const SECURITY_EVENTS_PER_MINUTE = 30;
export const SECURITY_EVENTS_GLOBAL_PER_MINUTE = 600;

/** The events that unauthenticated input can produce at will, and so are throttled. */
export const THROTTLED_SECURITY_EVENTS: ReadonlySet<OauthSecurityEventName> = new Set([
    "assertion_rejected",
    "introspection_rejected",
    "client_fetch_failed",
]);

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

/** Counts one row against `key`'s window; whether it still fits `limit`. */
function take(key: string, limit: number, now: number): boolean {
    const window = windows.get(key);
    if (!window || now - window.startedAt >= 60_000) {
        if (windows.size > 10_000) {
            for (const [stale, value] of windows) if (now - value.startedAt >= 60_000) windows.delete(stale);
        }
        windows.set(key, { startedAt: now, count: 1 });
        return true;
    }
    window.count += 1;
    return window.count <= limit;
}

/** Whether one more row of `input` may be written now (always, for an unthrottled event). */
function withinBudget(input: SecurityEventInput, now = Date.now()): boolean {
    if (!THROTTLED_SECURITY_EVENTS.has(input.event)) return true;
    const perSource = take(`${input.event}:${input.reason ?? ""}:${ipBucket(input.ip ?? null)}`, SECURITY_EVENTS_PER_MINUTE, now);
    if (!perSource) return false;
    return take(`${input.event}:*`, SECURITY_EVENTS_GLOBAL_PER_MINUTE, now);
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

function row(input: SecurityEventInput) {
    return {
        event: input.event,
        reason: input.reason?.slice(0, 48) ?? null,
        tenant_id: input.tenantId ?? null,
        grant_id: input.grantId ?? null,
        client_id: input.clientId ?? null,
        account_id: input.accountId ?? null,
        ip: inet(input.ip),
        detail: JSON.stringify(input.detail ?? {}),
    };
}

/** Writes the rows that still fit the budget, counted only now that they are actually written. */
function write(inputs: readonly SecurityEventInput[]): void {
    const rows = inputs.filter((input) => withinBudget(input)).map(row);
    if (rows.length === 0) return;
    trackMcpWrite("oauth_security_events", () =>
        db.connection("postgres_admin").table("oauth_security_events").multiInsert(rows),
    );
}

/**
 * Records security events in one batch insert after the current request moves on. With `after`, the
 * write waits for that transaction to commit and is dropped if it rolls back, so a revocation that
 * never happened leaves no event and spends no budget.
 */
export function recordSecurityEvents(inputs: readonly SecurityEventInput[], after?: QueryClientContract): void {
    if (inputs.length === 0) return;
    const trx = after as TransactionClientContract | undefined;
    if (trx?.isTransaction && typeof trx.after === "function" && !trx.isCompleted) {
        trx.after("commit", () => write(inputs));
        return;
    }
    write(inputs);
}

/** Records one security event; see {@link recordSecurityEvents}. */
export function recordSecurityEvent(input: SecurityEventInput, after?: QueryClientContract): void {
    recordSecurityEvents([input], after);
}
