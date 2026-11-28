import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

/** Payload keys that must never reach the audit log, whatever a caller passes. */
const SECRET_KEYS = /pass(word)?|secret|token|temporary_password|hash/i;

export interface PlatformAuditEntry {
    /** Dotted verb, e.g. `plan.update`, `tenant.suspend`, `domain.attach`. */
    action: string;
    entityKind: string;
    entityId?: number | null;
    tenantId?: number | null;
    /** Inputs or a diff. Keys matching {@link SECRET_KEYS} are stripped recursively. */
    payload?: object;
}

function scrub(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(scrub);
    if (value && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
            if (!SECRET_KEYS.test(key)) out[key] = scrub(inner);
        }
        return out;
    }
    return value;
}

/**
 * Operator audit trail for the control plane. Every platform mutation records one row: who
 * (`ctx.platformUser`, null for the system), what (`action` + entity), which shop, the scrubbed
 * inputs, and the request IP. Pass `trx` to write inside the mutation's own transaction so the audit
 * row commits (or rolls back) with the change.
 */
export const PlatformAudit = {
    async record(ctx: HttpContext | null, entry: PlatformAuditEntry, trx?: TransactionClientContract): Promise<void> {
        const client = trx ?? db.connection("postgres_admin");
        await client.table("platform_audit_log").insert({
            actor_platform_user_id: ctx?.platformUser ? Number(ctx.platformUser.id) : null,
            action: entry.action,
            entity_kind: entry.entityKind,
            entity_id: entry.entityId ?? null,
            tenant_id: entry.tenantId ?? null,
            payload: JSON.stringify(scrub(entry.payload ?? {})),
            ip_address: ctx?.request.ip() ?? null,
        });
    },
};
