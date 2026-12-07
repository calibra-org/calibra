import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { revokeGrantInTrx } from "#services/ai/grant_revocation";
import type { GrantRevokeReason } from "#services/ai/grant_types";
import { MCP_GRANT_IDLE_DAYS } from "#services/ai/tokens";

/**
 * The MCP housekeeping bodies (`docs/mcp.md` §3.6), tenant-less on `postgres_admin`. Every revocation
 * goes through `revokeGrantInTrx`, one grant per transaction, so the revocation listener sees each.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Rows a sweep touches per kind; batches keep one run from holding locks for long. */
const BATCH = 500;

function admin(): QueryClientContract {
    return db.connection("postgres_admin");
}

function ago(now: Date, ms: number): Date {
    return new Date(now.getTime() - ms);
}

async function revokeEach(
    rows: Array<{ id: number | string; tenant_id: number | string }>,
    reason: GrantRevokeReason,
): Promise<number> {
    let count = 0;
    for (const row of rows) {
        const revoked = await db
            .connection("postgres_admin")
            .transaction((trx) => revokeGrantInTrx(trx, row.tenant_id, row.id, reason));
        if (revoked) count += 1;
    }
    return count;
}

async function deleted(query: Promise<unknown>): Promise<number> {
    const result = await query;
    return typeof result === "number" ? result : Array.isArray(result) ? result.length : 0;
}

export interface AiSweepResult {
    idleExpired: number;
    tokensExpired: number;
    clientBlocked: number;
    plansExpired: number;
    plansFailed: number;
    requestsDeleted: number;
    codesDeleted: number;
    accessTokensDeleted: number;
    refreshTokensDeleted: number;
    dcrClientsDeleted: number;
    idempotencyKeysDeleted: number;
}

/** `ai-sweep` (hourly). */
export async function runAiSweep(now = new Date()): Promise<AiSweepResult> {
    const client = admin();
    const idle = (await client
        .from("oauth_grants")
        .whereNull("revoked_at")
        .where("last_used_at", "<", ago(now, MCP_GRANT_IDLE_DAYS * DAY_MS))
        .select("id", "tenant_id")
        .limit(BATCH)) as Array<{ id: number | string; tenant_id: number | string }>;
    const expiredTokens = (await client
        .from("oauth_grants as g")
        .join("mcp_personal_tokens as p", (join) => join.on("p.grant_id", "g.id").andOn("p.tenant_id", "g.tenant_id"))
        .whereNull("g.revoked_at")
        .whereNotNull("p.expires_at")
        .where("p.expires_at", "<=", now)
        .select("g.id", "g.tenant_id")
        .limit(BATCH)) as Array<{ id: number | string; tenant_id: number | string }>;
    const blocked = (await client
        .from("oauth_grants as g")
        .join("oauth_clients as c", "c.id", "g.client_id")
        .whereNull("g.revoked_at")
        .whereNotNull("c.blocked_at")
        .select("g.id", "g.tenant_id")
        .limit(BATCH)) as Array<{ id: number | string; tenant_id: number | string }>;

    const result: AiSweepResult = {
        idleExpired: await revokeEach(idle, "idle_expired"),
        tokensExpired: await revokeEach(expiredTokens, "token_expired"),
        clientBlocked: await revokeEach(blocked, "client_blocked"),
        plansExpired: await deleted(
            client
                .from("mcp_plans")
                .whereIn("status", ["previewed", "awaiting_approval", "approved"])
                .where("expires_at", "<=", now)
                .update({ status: "expired", updated_at: now }),
        ),
        plansFailed: await deleted(
            client
                .from("mcp_plans")
                .where("status", "applying")
                .whereNotNull("applying_expires_at")
                .where("applying_expires_at", "<=", now)
                .update({ status: "failed", updated_at: now }),
        ),
        requestsDeleted: await deleted(
            client
                .from("oauth_authorization_requests")
                .where((q) => q.where("expires_at", "<", ago(now, DAY_MS)).orWhere("consumed_at", "<", ago(now, DAY_MS)))
                .delete(),
        ),
        codesDeleted: await deleted(
            client
                .from("oauth_authorization_codes")
                .where((q) => q.where("expires_at", "<", ago(now, DAY_MS)).orWhere("consumed_at", "<", ago(now, DAY_MS)))
                .delete(),
        ),
        accessTokensDeleted: await deleted(
            client
                .from("oauth_access_tokens")
                .where("expires_at", "<", ago(now, 7 * DAY_MS))
                .delete(),
        ),
        refreshTokensDeleted: await deleted(
            client
                .from("oauth_refresh_tokens")
                .whereNotNull("rotated_at")
                .where("rotated_at", "<", ago(now, 30 * DAY_MS))
                .delete(),
        ),
        dcrClientsDeleted: await deleted(
            client
                .from("oauth_clients")
                .where("kind", "dcr")
                .where("created_at", "<", ago(now, DAY_MS))
                .whereNotExists((q) => q.from("oauth_grants").whereRaw("oauth_grants.client_id = oauth_clients.id"))
                .whereNotExists((q) =>
                    q.from("oauth_authorization_requests").whereRaw("oauth_authorization_requests.client_id = oauth_clients.id"),
                )
                .delete(),
        ),
        idempotencyKeysDeleted: await deleted(
            client.from("admin_idempotency_keys").where("created_at", "<", ago(now, DAY_MS)).delete(),
        ),
    };
    return result;
}

export interface McpLogPruneResult {
    requestLog: number;
    budgetUsage: number;
    priceBaselines: number;
    securityEvents: number;
}

/** `mcp-log-prune` (daily). */
export async function runMcpLogPrune(now = new Date()): Promise<McpLogPruneResult> {
    const client = admin();
    const dayCutoff = ago(now, 35 * DAY_MS)
        .toISOString()
        .slice(0, 10);
    return {
        requestLog: await deleted(
            client
                .from("mcp_request_log")
                .where("occurred_at", "<", ago(now, 90 * DAY_MS))
                .delete(),
        ),
        budgetUsage: await deleted(client.from("ai_budget_usage").where("day", "<", dayCutoff).delete()),
        priceBaselines: await deleted(client.from("ai_price_baselines").where("day", "<", dayCutoff).delete()),
        securityEvents: await deleted(
            client
                .from("oauth_security_events")
                .where("occurred_at", "<", ago(now, 180 * DAY_MS))
                .delete(),
        ),
    };
}
