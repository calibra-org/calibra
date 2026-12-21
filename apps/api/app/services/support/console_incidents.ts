import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import SupportTicket from "#models/support_ticket";
import SupportTicketMessage from "#models/support_ticket_message";
import { PlatformAudit } from "#services/platform/platform_audit";
import { operatorOf } from "#services/support/console_ticket_service";
import { admin, withShopContext } from "#services/support/operator_context";
import { applyTransition, loadSlaRuntime } from "#services/support/sla_service";
import { nudgeTicket } from "#services/support/ticket_live";
import { dispatchSupportNotify } from "#services/support/ticket_notifier";
import { type FeatureRequestStatus, type IncidentStatus, transition } from "#services/support/ticket_rules";
import { writeEvent } from "#services/support/ticket_service";
import { currentTenantId } from "#services/tenant_context";

/**
 * Incidents and the feature-request tracker in the console (`docs/support.md` §3 "Incidents").
 *
 * An incident is created with its first status; posting an update records it, writes ONE templated
 * public message into every linked open ticket, and tells each affected shop once (in-app and mail
 * every time, SMS once per member and incident: `SupportNotifyJob` `incident_update`). Resolving moves
 * the linked open tickets to solved without the CSAT ask (the update is the only notice). A feature
 * request's +1 count is the number of shops with a linked ticket; marking it shipped tells everyone
 * linked (in-app and mail).
 */

/** What the shop reads as the incident status, in the broadcast message. */
export const INCIDENT_STATUS_LABEL_FA: Record<IncidentStatus, string> = {
    investigating: "در حال بررسی",
    identified: "علت پیدا شد",
    monitoring: "در حال پایش",
    resolved: "برطرف شد",
};

/** The templated public message an update writes into linked tickets. */
export function incidentBroadcastText(title: string, status: IncidentStatus, body: string): string {
    const head = `به‌روزرسانی اختلال «${title}»: ${INCIDENT_STATUS_LABEL_FA[status]}`;
    const text = body.trim();
    return text ? `${head}\n\n${text}` : head;
}

function notFound(): PlatformError {
    return new PlatformError(404, "E_INCIDENT_NOT_FOUND", "Incident not found");
}

const iso = (value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/** `PlatformSupportIncident`. */
export async function incidentPayload(id: number) {
    const row = (await admin().from("support_incidents").where("id", id).first()) as Record<string, unknown> | null;
    if (!row) throw notFound();
    const [payload] = await incidentPayloads([row]);
    return payload!;
}

async function incidentPayloads(rows: Array<Record<string, unknown>>) {
    const ids = rows.map((row) => Number(row.id));
    if (ids.length === 0) return [];
    const updates = (await admin()
        .from("support_incident_updates as u")
        .leftJoin("platform_users as p", "p.id", "u.posted_by_platform_user_id")
        .whereIn("u.incident_id", ids)
        .orderBy("u.created_at", "desc")
        .orderBy("u.id", "desc")
        .select("u.id", "u.incident_id", "u.status", "u.body", "u.created_at", "p.name as posted_by")) as Array<
        Record<string, unknown>
    >;
    const counts = (await admin()
        .from("support_tickets")
        .whereIn("incident_id", ids)
        .groupBy("incident_id")
        .select(
            "incident_id",
            admin().raw("count(*)::int as tickets"),
            admin().raw("count(*) filter (where status not in ('solved', 'closed'))::int as open_tickets"),
            admin().raw("count(distinct tenant_id)::int as shops"),
        )) as Array<{ incident_id: number | string; tickets: number; open_tickets: number; shops: number }>;
    const countOf = new Map(counts.map((row) => [Number(row.incident_id), row]));
    return rows.map((row) => {
        const id = Number(row.id);
        const count = countOf.get(id);
        return {
            id,
            title: String(row.title),
            body: String(row.body ?? ""),
            status: String(row.status),
            affected_categories: Array.isArray(row.affected_categories) ? (row.affected_categories as string[]) : [],
            started_at: iso(row.started_at),
            resolved_at: iso(row.resolved_at),
            updated_at: iso(row.updated_at),
            tickets: count?.tickets ?? 0,
            open_tickets: count?.open_tickets ?? 0,
            shops: count?.shops ?? 0,
            updates: updates
                .filter((update) => Number(update.incident_id) === id)
                .map((update) => ({
                    id: Number(update.id),
                    status: String(update.status),
                    body: String(update.body),
                    posted_by: update.posted_by === null ? null : String(update.posted_by),
                    created_at: iso(update.created_at),
                })),
        };
    });
}

/** Incidents, active first, then the most recent. */
export async function listIncidents(filter: { active?: boolean }) {
    const query = admin()
        .from("support_incidents")
        .orderByRaw("CASE WHEN status = 'resolved' THEN 1 ELSE 0 END")
        .orderBy("started_at", "desc")
        .limit(100);
    if (filter.active === true) query.whereNot("status", "resolved");
    if (filter.active === false) query.where("status", "resolved");
    return incidentPayloads((await query.select("*")) as Array<Record<string, unknown>>);
}

export interface IncidentInput {
    title?: string;
    body?: string;
    status?: IncidentStatus;
    affectedCategories?: string[];
}

export async function createIncident(ctx: HttpContext, input: Required<Pick<IncidentInput, "title">> & IncidentInput) {
    const operator = operatorOf(ctx);
    const status = input.status ?? "investigating";
    const id = await admin().transaction(async (trx) => {
        const [row] = (await trx
            .table("support_incidents")
            .insert({
                title: input.title.trim(),
                body: (input.body ?? "").trim(),
                status,
                affected_categories: input.affectedCategories ?? [],
                resolved_at: status === "resolved" ? new Date() : null,
                created_by_platform_user_id: operator.id,
            })
            .returning("id")) as Array<{ id: number | string }>;
        const incidentId = Number(row!.id);
        await trx.table("support_incident_updates").insert({
            incident_id: incidentId,
            status,
            body: (input.body ?? "").trim() || input.title.trim(),
            posted_by_platform_user_id: operator.id,
        });
        await PlatformAudit.record(
            ctx,
            {
                action: "support.incident.create",
                entityKind: "support_incident",
                entityId: incidentId,
                payload: { title: input.title, status },
            },
            trx,
        );
        return incidentId;
    });
    return incidentPayload(id);
}

/** Title, body and affected topics. A same-value PATCH writes nothing. */
export async function updateIncident(ctx: HttpContext, id: number, input: IncidentInput) {
    const changed = await admin().transaction(async (trx) => {
        const row = (await trx.from("support_incidents").where("id", id).forUpdate().first()) as Record<string, unknown> | null;
        if (!row) throw notFound();
        const patch: Record<string, unknown> = {};
        if (input.title !== undefined && input.title.trim() !== row.title) patch.title = input.title.trim();
        if (input.body !== undefined && input.body.trim() !== row.body) patch.body = input.body.trim();
        if (input.affectedCategories !== undefined) {
            const current = (row.affected_categories as string[] | null) ?? [];
            if (current.join("\u0000") !== input.affectedCategories.join("\u0000"))
                patch.affected_categories = input.affectedCategories;
        }
        if (Object.keys(patch).length === 0) return false;
        await trx
            .from("support_incidents")
            .where("id", id)
            .update({ ...patch, updated_at: new Date() });
        await PlatformAudit.record(
            ctx,
            { action: "support.incident.update", entityKind: "support_incident", entityId: id, payload: patch },
            trx,
        );
        return true;
    });
    return { data: await incidentPayload(id), changed };
}

/** Deletes an incident nothing is linked to (409 `E_INCIDENT_IN_USE` otherwise). */
export async function deleteIncident(ctx: HttpContext, id: number): Promise<void> {
    await admin().transaction(async (trx) => {
        const row = await trx.from("support_incidents").where("id", id).forUpdate().first();
        if (!row) throw notFound();
        const linked = await trx.from("support_tickets").where("incident_id", id).select("id").first();
        if (linked) throw new PlatformError(409, "E_INCIDENT_IN_USE", "Tickets are linked to this incident");
        await trx.from("support_incidents").where("id", id).delete();
        await PlatformAudit.record(ctx, { action: "support.incident.delete", entityKind: "support_incident", entityId: id }, trx);
    });
}

/**
 * Posts an update: records it, moves the incident's status, broadcasts one public message to every
 * linked open ticket and notifies every affected shop once; `resolved` also solves the linked open
 * tickets (no CSAT ask).
 */
export async function postIncidentUpdate(ctx: HttpContext, id: number, input: { status: IncidentStatus; body: string }) {
    const operator = operatorOf(ctx);
    const incident = await admin().transaction(async (trx) => {
        const row = (await trx.from("support_incidents").where("id", id).forUpdate().first()) as Record<string, unknown> | null;
        if (!row) throw notFound();
        await trx.table("support_incident_updates").insert({
            incident_id: id,
            status: input.status,
            body: input.body.trim(),
            posted_by_platform_user_id: operator.id,
        });
        await trx
            .from("support_incidents")
            .where("id", id)
            .update({
                status: input.status,
                resolved_at: input.status === "resolved" ? (row.resolved_at ?? new Date()) : null,
                updated_at: new Date(),
            });
        await PlatformAudit.record(
            ctx,
            {
                action: "support.incident.post_update",
                entityKind: "support_incident",
                entityId: id,
                payload: { status: input.status },
            },
            trx,
        );
        return { title: String(row.title) };
    });

    const tenants = (await admin()
        .from("support_tickets")
        .where("incident_id", id)
        .distinct("tenant_id")
        .union((sub) => {
            sub.from("support_incident_subscriptions").where("incident_id", id).distinct("tenant_id");
        })) as Array<{ tenant_id: number | string }>;
    const text = incidentBroadcastText(incident.title, input.status, input.body);
    let broadcast = 0;
    let solved = 0;
    for (const tenantId of new Set(tenants.map((row) => Number(row.tenant_id)))) {
        await withShopContext(tenantId, async (trx) => {
            const tickets = await SupportTicket.query()
                .where("tenant_id", String(tenantId))
                .where("incident_id", id)
                .whereNot("status", "closed")
                .where("spam", false)
                .forUpdate();
            const runtime = tickets.length > 0 ? await loadSlaRuntime(trx, currentTenantId()) : null;
            const now = new Date();
            for (const ticket of tickets) {
                const ticketId = Number(ticket.id);
                await SupportTicketMessage.create({
                    ticketId,
                    authorKind: "system",
                    authorUserId: null,
                    authorPlatformUserId: null,
                    visibility: "public",
                    body: text,
                    bodyText: text,
                    source: "system",
                    mentions: [],
                });
                ticket.lastMessageAt = DateTime.fromJSDate(now).toUTC();
                if (input.status === "resolved" && ticket.status !== "solved") {
                    const result = transition(
                        {
                            status: ticket.status,
                            firstRespondedAt: ticket.firstRespondedAt?.toJSDate() ?? null,
                            nextResponseDueAt: ticket.nextResponseDueAt?.toJSDate() ?? null,
                            solvedAt: ticket.solvedAt?.toJSDate() ?? null,
                        },
                        { kind: "incident_resolved" },
                    );
                    applyTransition(ticket, result, runtime!, now);
                    await writeEvent(ticketId, "status", {
                        from: result.from,
                        to: result.to,
                        actorKind: "operator",
                        actorId: operator.id,
                        payload: { by: "incident", title: incident.title },
                    });
                    solved += 1;
                }
                ticket.version += 1;
                await ticket.save();
                nudgeTicket(ticketId);
                broadcast += 1;
            }
            dispatchSupportNotify({ kind: "incident_update", tenantId, incidentId: id });
        });
    }
    return { data: await incidentPayload(id), broadcast, solved };
}

/** `PlatformSupportFeatureRequest` rows. */
export async function listFeatureRequests(filter: { status?: FeatureRequestStatus; q?: string }) {
    const query = admin().from("support_feature_requests").orderBy("votes_count", "desc").orderBy("id", "desc").limit(200);
    if (filter.status) query.where("status", filter.status);
    if (filter.q?.trim()) query.whereILike("title", `%${filter.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const rows = (await query.select("*")) as Array<Record<string, unknown>>;
    return rows.map(featurePayload);
}

export function featurePayload(row: Record<string, unknown>) {
    return {
        id: Number(row.id),
        title: String(row.title),
        body: String(row.body ?? ""),
        status: String(row.status),
        category_key: row.category_key === null ? null : String(row.category_key),
        votes_count: Number(row.votes_count ?? 0),
        shipped_at: iso(row.shipped_at),
        created_at: iso(row.created_at),
        updated_at: iso(row.updated_at),
    };
}

async function featureRow(id: number) {
    const row = (await admin().from("support_feature_requests").where("id", id).first()) as Record<string, unknown> | null;
    if (!row) throw new PlatformError(404, "E_FEATURE_REQUEST_NOT_FOUND", "Feature request not found");
    return row;
}

export interface FeatureInput {
    title?: string;
    body?: string;
    status?: FeatureRequestStatus;
    categoryKey?: string | null;
}

export async function createFeatureRequest(ctx: HttpContext, input: FeatureInput & { title: string }) {
    const operator = operatorOf(ctx);
    const [row] = (await admin()
        .table("support_feature_requests")
        .insert({
            title: input.title.trim(),
            body: (input.body ?? "").trim(),
            status: input.status ?? "open",
            category_key: input.categoryKey ?? null,
            shipped_at: input.status === "shipped" ? new Date() : null,
            created_by_platform_user_id: operator.id,
        })
        .returning("id")) as Array<{ id: number | string }>;
    const id = Number(row!.id);
    await PlatformAudit.record(ctx, {
        action: "support.feature.create",
        entityKind: "support_feature_request",
        entityId: id,
        payload: { title: input.title },
    });
    return featurePayload(await featureRow(id));
}

/**
 * Title, body, status, topic. The first move to `shipped` stamps `shipped_at` and tells every member
 * on a linked ticket (in-app and mail, never SMS). A same-value PATCH writes nothing.
 */
export async function updateFeatureRequest(ctx: HttpContext, id: number, input: FeatureInput) {
    const result = await admin().transaction(async (trx) => {
        const row = (await trx.from("support_feature_requests").where("id", id).forUpdate().first()) as Record<
            string,
            unknown
        > | null;
        if (!row) throw new PlatformError(404, "E_FEATURE_REQUEST_NOT_FOUND", "Feature request not found");
        const patch: Record<string, unknown> = {};
        if (input.title !== undefined && input.title.trim() !== row.title) patch.title = input.title.trim();
        if (input.body !== undefined && input.body.trim() !== row.body) patch.body = input.body.trim();
        if (input.categoryKey !== undefined && input.categoryKey !== row.category_key) patch.category_key = input.categoryKey;
        let shipped = false;
        if (input.status !== undefined && input.status !== row.status) {
            patch.status = input.status;
            if (input.status === "shipped" && !row.shipped_at) {
                patch.shipped_at = new Date();
                shipped = true;
            }
        }
        if (Object.keys(patch).length === 0) return { changed: false, shipped: false, title: String(row.title) };
        await trx
            .from("support_feature_requests")
            .where("id", id)
            .update({ ...patch, updated_at: new Date() });
        await PlatformAudit.record(
            ctx,
            { action: "support.feature.update", entityKind: "support_feature_request", entityId: id, payload: patch },
            trx,
        );
        return { changed: true, shipped, title: String(patch.title ?? row.title) };
    });
    let notified = 0;
    if (result.shipped) {
        const tickets = (await admin()
            .from("support_tickets")
            .where("feature_request_id", id)
            .where("spam", false)
            .select("id", "tenant_id")) as Array<{ id: number | string; tenant_id: number | string }>;
        for (const ticket of tickets) {
            dispatchSupportNotify({
                kind: "members",
                tenantId: Number(ticket.tenant_id),
                ticketId: Number(ticket.id),
                moment: "feature_shipped",
                title: result.title,
            });
            notified += 1;
        }
    }
    return { data: featurePayload(await featureRow(id)), changed: result.changed, notified };
}

export async function deleteFeatureRequest(ctx: HttpContext, id: number): Promise<void> {
    await featureRow(id);
    await admin().transaction(async (trx) => {
        await trx.from("support_tickets").where("feature_request_id", id).update({ feature_request_id: null });
        await trx.from("support_feature_requests").where("id", id).delete();
        await PlatformAudit.record(
            ctx,
            { action: "support.feature.delete", entityKind: "support_feature_request", entityId: id },
            trx,
        );
    });
}
