import type { StatusTone } from "#/components/StatusBadge";
import type { AiActivityEntry, AiConnectionEvent } from "#/lib/queries/ai";

/**
 * Pure rules of the AI activity page (`docs/mcp.md` §4.5): how a request's outcome reads, and what
 * a connection event says. The API's codes stay the source; these only pick words and tones.
 */

export type RequestOutcome = "ok" | "refused" | "failed";

/** A 2xx/3xx answer did its job, a 4xx was refused (policy, budget, validation), a 5xx failed. */
export function requestOutcome(status: number): RequestOutcome {
    if (status >= 500) return "failed";
    if (status >= 400) return "refused";
    return "ok";
}

const OUTCOME_TONES: Readonly<Record<RequestOutcome, StatusTone>> = {
    ok: "neutral",
    refused: "warning",
    failed: "danger",
};

export function outcomeTone(outcome: RequestOutcome): StatusTone {
    return OUTCOME_TONES[outcome];
}

/** The audit actions (`ai.<name>`) the connections tab knows by name; others print their raw action. */
export const CONNECTION_EVENT_ACTIONS = [
    "connection_created",
    "connection_revoked",
    "connections_revoked_all",
    "personal_token_created",
] as const;
export type ConnectionEventAction = (typeof CONNECTION_EVENT_ACTIONS)[number];

/** The message key of an `ai.*` audit action, or `null` for one the page does not name. */
export function knownEventAction(action: string): ConnectionEventAction | null {
    const name = action.startsWith("ai.") ? action.slice(3) : null;
    return name !== null && (CONNECTION_EVENT_ACTIONS as readonly string[]).includes(name)
        ? (name as ConnectionEventAction)
        : null;
}

/** Why a connection ended (`oauth_grants.revoke_reason`), when the event names it. */
export const REVOKE_REASONS = [
    "user_revoked",
    "admin_revoked",
    "owner_revoked_all",
    "member_removed",
    "member_left",
    "role_changed",
    "account_deactivated",
    "password_changed",
    "idle_expired",
    "token_expired",
    "refresh_reuse",
    "code_reuse",
    "superseded",
    "client_revoked",
    "client_blocked",
    "shop_closed",
] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];

export function revokeReasonOf(event: Pick<AiConnectionEvent, "detail">): RevokeReason | null {
    const reason = event.detail.reason;
    return typeof reason === "string" && (REVOKE_REASONS as readonly string[]).includes(reason) ? (reason as RevokeReason) : null;
}

/** The changes a request wrote, grouped by action: `[{ action, count }]` in first-seen order. */
export function changeSummary(entry: Pick<AiActivityEntry, "changes">): Array<{ action: string; count: number }> {
    const out: Array<{ action: string; count: number }> = [];
    for (const change of entry.changes) {
        const found = out.find((row) => row.action === change.action);
        if (found) found.count += 1;
        else out.push({ action: change.action, count: 1 });
    }
    return out;
}
