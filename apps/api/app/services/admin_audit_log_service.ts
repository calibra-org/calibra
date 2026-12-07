import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import AdminAuditLog from "#models/admin_audit_log";
import type { McpRequestContext } from "#services/ai/grant_types";
import { currentMcpRequest } from "#services/ai/mcp_request_store";
import { impersonatorOf } from "#services/auth/impersonation";

export interface RecordAuditOptions {
    ctx?: HttpContext;
    actorUserId?: bigint | number | null;
    action: string;
    entityKind: string;
    entityId: bigint | number | null;
    payload?: Record<string, unknown>;
    trx?: TransactionClientContract;
    /**
     * The shop, for a write outside a tenant request (the tenant-less staff routes pass a
     * `postgres_admin` transaction and name the tenant explicitly). Inside a tenant request the
     * tenant-scope preload stamps it.
     */
    tenantId?: bigint | number;
}

/**
 * Persists an admin-action row to `admin_audit_log`. Pass `ctx` to derive the actor (the membership
 * the route's guard already authenticated, `ctx.auth.user`; this never runs a guard itself, so an
 * `act_` bearer is never re-checked by the default `api` guard) and the IP address; pass
 * `actorUserId` explicitly when the action runs outside the request lifecycle (background jobs, etc.).
 * A row written under a console impersonation token records `impersonated_by` in its payload
 * (`docs/multi-workspace.md` §2.3). A row written under an MCP grant request (`ctx.mcp`, or the
 * grant request the async call tree serves) is stamped `via = 'mcp'` with the grant, the client and
 * the tool, and `payload.mcp` (`docs/mcp.md` §4.9.6). Never blocks the calling request — failures are
 * logged but swallowed.
 */
export async function recordAudit(options: RecordAuditOptions): Promise<void> {
    const { ctx, actorUserId, action, entityKind, entityId, payload, trx } = options;
    let resolvedActor: bigint | number | null = actorUserId ?? null;
    const user = ctx?.auth?.user;
    if (resolvedActor === null && user) resolvedActor = Number(user.id);
    const impersonatedBy = impersonatorOf(user?.currentAccessToken ?? ctx?.accountToken);
    try {
        const row = new AdminAuditLog();
        row.actorUserId = resolvedActor;
        row.action = action;
        row.entityKind = entityKind;
        row.entityId = entityId;
        row.payload = impersonatedBy === null ? (payload ?? {}) : { ...payload, impersonated_by: impersonatedBy };
        const mcp = ctx?.mcp ?? currentMcpRequest();
        if (mcp) stampMcp(row, mcp);
        if (options.tenantId !== undefined) row.tenantId = options.tenantId;
        row.ipAddress = ctx?.request.ip() ?? null;
        row.occurredAt = DateTime.utc();
        if (trx) row.useTransaction(trx);
        await row.save();
    } catch (error) {
        ctx?.logger.warn({ err: error }, "admin_audit_log_write_failed");
    }
}

/** The MCP attribution of an audit row (`docs/mcp.md` §3.4 "Audit columns", §4.9.6). */
function stampMcp(row: AdminAuditLog, mcp: McpRequestContext): void {
    row.via = "mcp";
    row.oauthGrantId = mcp.grant.id;
    row.oauthClientId = mcp.clientId;
    row.mcpTool = mcp.tool;
    row.payload = {
        ...row.payload,
        mcp: {
            request_id: mcp.requestId,
            plan_id: mcp.plan?.publicId ?? null,
            plan_op: mcp.plan && mcp.plan.op >= 0 ? mcp.plan.op : null,
            client_name: mcp.clientName,
            args_sha256: mcp.argsSha256 ?? null,
        },
    };
}
