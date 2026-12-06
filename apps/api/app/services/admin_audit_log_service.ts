import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import AdminAuditLog from "#models/admin_audit_log";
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
 * (`docs/multi-workspace.md` §2.3). Never blocks the calling request — failures are logged but
 * swallowed.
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
        if (options.tenantId !== undefined) row.tenantId = options.tenantId;
        row.ipAddress = ctx?.request.ip() ?? null;
        row.occurredAt = DateTime.utc();
        if (trx) row.useTransaction(trx);
        await row.save();
    } catch (error) {
        ctx?.logger.warn({ err: error }, "admin_audit_log_write_failed");
    }
}
