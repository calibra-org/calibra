import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { can } from "#authz/capabilities";
import { TeamErrors } from "#exceptions/team_error";
import AdminAuditLog from "#models/admin_audit_log";
import McpRequestLog from "#models/mcp_request_log";
import { AI_AUDIT_ENTITY_KINDS } from "#services/ai/audit_names";
import { ActorDirectory } from "#services/members/actor_directory";
import { actingMember } from "#services/oauth/acting_member";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminAiActivityView, adminAiConnectionEventsView } from "#table_views/admin/ai_activity";
import { aiActivityListValidator, aiConnectionEventsListValidator } from "#validators/oauth/ai_validator";

type Scope = "mine" | "all";

/** `scope=all` needs `ai.manage` (403 `E_ROLE_REQUIRED` otherwise). */
function scopeOf(ctx: HttpContext, raw: Scope | undefined): Scope {
    const scope = raw ?? "mine";
    if (scope === "all" && !can(actingMember(ctx).role, "ai.manage")) throw TeamErrors.roleRequired("admin");
    return scope;
}

/** What each request changed: the audit rows stamped with its `payload.mcp.request_id`. */
async function changesByRequest(
    trx: TransactionClientContract,
    tenantId: number,
    requestIds: string[],
): Promise<Map<string, Array<{ action: string; entity_kind: string; entity_id: number | null }>>> {
    const out = new Map<string, Array<{ action: string; entity_kind: string; entity_id: number | null }>>();
    if (requestIds.length === 0) return out;
    const rows = (await trx
        .from("admin_audit_log")
        .where("tenant_id", tenantId)
        .where("via", "mcp")
        .whereRaw("payload->'mcp'->>'request_id' = ANY(?)", [requestIds])
        .orderBy("id", "asc")
        .select("action", "entity_kind", "entity_id", trx.raw("payload->'mcp'->>'request_id' AS request_id"))) as Array<{
        action: string;
        entity_kind: string;
        entity_id: number | string | null;
        request_id: string;
    }>;
    for (const row of rows) {
        const list = out.get(row.request_id) ?? [];
        list.push({
            action: row.action,
            entity_kind: row.entity_kind,
            entity_id: row.entity_id === null ? null : Number(row.entity_id),
        });
        out.set(row.request_id, list);
    }
    return out;
}

async function lookup(
    trx: TransactionClientContract,
    table: string,
    column: string,
    ids: number[],
): Promise<Map<number, string>> {
    if (ids.length === 0) return new Map();
    const rows = (await trx
        .from(table)
        .whereIn("id", [...new Set(ids)])
        .select("id", column)) as Array<Record<string, string | number>>;
    return new Map(rows.map((row) => [Number(row.id), String(row[column])]));
}

/**
 * The AI activity page (`docs/mcp.md` §4.5): every request the shop's AI connections made (own
 * connections; every member's with `scope=all` and `ai.manage`), each with what it changed, and a
 * second tab of connection events (the `ai_grant` audit rows). The first audit **read** API in the
 * repo; it reads only MCP rows.
 */
export default class AdminAiActivityController {
    /** `GET /api/v1/admin/ai/activity`. */
    async index(ctx: HttpContext) {
        const parsed = (await aiActivityListValidator.validate(ctx.request.qs())) as Awaited<
            ReturnType<typeof aiActivityListValidator.validate>
        > & { scope?: Scope; pii?: boolean };
        const scope = scopeOf(ctx, parsed.scope);
        const member = actingMember(ctx);
        const tenantId = Number(currentTenantId());
        const trx = currentTrx();
        const builder = McpRequestLog.query({ client: trx }).where("tenant_id", tenantId);
        if (scope === "mine") builder.where("user_id", member.userId);
        if (parsed.pii === true) builder.where("pii_rows", ">", 0);
        if (parsed.pii === false) builder.where("pii_rows", 0);
        const { data, meta } = await adminAiActivityView.run(builder, parsed);
        const rows = data as McpRequestLog[];
        const changes = await changesByRequest(
            trx,
            tenantId,
            rows.map((row) => row.requestId).filter((id): id is string => typeof id === "string"),
        );
        const labels = await ActorDirectory.labels(
            tenantId,
            rows.map((row) => row.userId),
            trx,
        );
        const connections = await lookup(
            trx,
            "oauth_grants",
            "name",
            rows.map((row) => Number(row.grantId)),
        );
        const plans = await lookup(
            trx,
            "mcp_plans",
            "public_id",
            rows.filter((row) => row.planId !== null).map((row) => Number(row.planId)),
        );
        return {
            data: rows.map((row) => ({
                id: Number(row.id),
                connection: { id: Number(row.grantId), name: connections.get(Number(row.grantId)) ?? null },
                member: { id: Number(row.userId), name: labels.get(Number(row.userId))?.label ?? null },
                tool: row.tool,
                route_name: row.routeName,
                method: row.method,
                status: row.status,
                error_code: row.errorCode,
                duration_ms: row.durationMs,
                plan_id: row.planId === null ? null : (plans.get(Number(row.planId)) ?? null),
                plan_op: row.planOp,
                pii_rows: row.piiRows,
                occurred_at: row.occurredAt.toUTC().toISO()!,
                changes: row.requestId ? (changes.get(row.requestId) ?? []) : [],
            })),
            meta,
        };
    }

    /** `GET /api/v1/admin/ai/activity/connections`. */
    async connections(ctx: HttpContext) {
        const parsed = (await aiConnectionEventsListValidator.validate(ctx.request.qs())) as Awaited<
            ReturnType<typeof aiConnectionEventsListValidator.validate>
        > & { scope?: Scope };
        const scope = scopeOf(ctx, parsed.scope);
        const member = actingMember(ctx);
        const tenantId = Number(currentTenantId());
        const trx = currentTrx();
        const builder = AdminAuditLog.query({ client: trx })
            .where("tenant_id", tenantId)
            .where("entity_kind", AI_AUDIT_ENTITY_KINDS.grant);
        if (scope === "mine") {
            builder.whereIn("entity_id", (sub) => sub.from("oauth_grants").where("user_id", member.userId).select("id"));
        }
        const { data, meta } = await adminAiConnectionEventsView.run(builder, parsed);
        const rows = data as AdminAuditLog[];
        const labels = await ActorDirectory.labels(
            tenantId,
            rows.map((row) => row.actorUserId).filter((id) => id !== null),
            trx,
        );
        const connections = await lookup(
            trx,
            "oauth_grants",
            "name",
            rows.filter((row) => row.entityId !== null).map((row) => Number(row.entityId)),
        );
        return {
            data: rows.map((row) => {
                const payload = { ...(row.payload as Record<string, unknown>) };
                delete payload.mcp;
                const actorId = row.actorUserId === null ? null : Number(row.actorUserId);
                return {
                    id: Number(row.id),
                    action: row.action,
                    connection: {
                        id: row.entityId === null ? null : Number(row.entityId),
                        name: row.entityId === null ? null : (connections.get(Number(row.entityId)) ?? null),
                    },
                    actor: actorId === null ? null : { id: actorId, name: labels.get(actorId)?.label ?? null },
                    detail: payload,
                    occurred_at: row.occurredAt.toUTC().toISO()!,
                };
            }),
            meta,
        };
    }
}
