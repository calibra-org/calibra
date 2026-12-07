import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import { createHash } from "node:crypto";

/**
 * The MCP request log (`docs/mcp.md` §3.4 `mcp_request_log`, §4.9.6): one row per grant request that
 * reached `enforceMcpPolicy`.
 *
 * - A request on a route whose policy declares `pii: count` and that succeeds writes its row
 *   **synchronously on the request transaction** ({@link writeRequestLogInTrx}): it commits with the
 *   read, and a failure to write fails the request.
 * - Every other row (failed and rolled-back calls included, which enumeration detection needs) is
 *   written after the response on `postgres_admin` with an explicit `tenant_id`
 *   ({@link queueRequestLog}), tracked like the access-token `last_used_at` touches and flushed on
 *   shutdown and in tests ({@link flushMcpWrites}).
 */

/** Customer ids kept in `pii_entity_ids`; above this only their sha256 is stored. */
export const PII_IDS_MAX = 200;

export interface RequestLogRow {
    tenantId: number;
    grantId: number;
    userId: number;
    clientId: number | null;
    tool: string | null;
    requestId: string | null;
    routeName: string | null;
    method: string;
    status: number;
    errorCode: string | null;
    durationMs: number;
    planId: number | null;
    planOp: number | null;
    piiRows: number;
    piiEntityIds: readonly number[] | null;
    ip: string | null;
}

const pending = new Set<Promise<unknown>>();

/**
 * Tracks a write that runs after the response (or after commit), so tests and graceful shutdown can
 * wait for it. Failures are logged and swallowed: these rows are a side channel.
 */
export function trackMcpWrite(label: string, work: () => Promise<unknown>): void {
    const write: Promise<unknown> = Promise.resolve()
        .then(work)
        .catch((error: unknown) => {
            logger.warn({ err: error, write: label }, "mcp background write failed");
        })
        .finally(() => pending.delete(write));
    pending.add(write);
}

/** Waits for every MCP background write still in flight (request log, security events, grant touches). */
export async function flushMcpWrites(): Promise<void> {
    while (pending.size > 0) await Promise.all(pending);
}

function columns(row: RequestLogRow): Record<string, unknown> {
    const ids = row.piiEntityIds ?? null;
    const overflow = ids !== null && ids.length > PII_IDS_MAX;
    return {
        tenant_id: row.tenantId,
        grant_id: row.grantId,
        user_id: row.userId,
        client_id: row.clientId,
        tool: row.tool?.slice(0, 64) ?? null,
        request_id: row.requestId?.slice(0, 64) ?? null,
        route_name: row.routeName?.slice(0, 96) ?? null,
        method: row.method.slice(0, 8),
        status: row.status,
        error_code: row.errorCode?.slice(0, 48) ?? null,
        duration_ms: Math.max(0, Math.round(row.durationMs)),
        plan_id: row.planId,
        plan_op: row.planOp,
        pii_rows: row.piiRows,
        pii_entity_ids: ids === null || overflow ? null : ids.map(Number),
        pii_entity_ids_sha256:
            ids !== null && overflow
                ? createHash("sha256").update(ids.map(String).toSorted().join(","), "utf8").digest("hex")
                : null,
        ip: row.ip,
    };
}

/** Writes the row on `client` (the request transaction): the synchronous PII path. Throws on failure. */
export async function writeRequestLogInTrx(client: QueryClientContract, row: RequestLogRow): Promise<void> {
    await client.table("mcp_request_log").insert(columns(row));
}

/** Writes the row after the response on `postgres_admin`, with the explicit tenant id. */
export function queueRequestLog(row: RequestLogRow): void {
    trackMcpWrite("mcp_request_log", () => db.connection("postgres_admin").table("mcp_request_log").insert(columns(row)));
}
