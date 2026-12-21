import { DateTime } from "luxon";

import SupportDeflection from "#models/support_deflection";
import SupportIncidentSubscription from "#models/support_incident_subscription";
import type SupportTicket from "#models/support_ticket";
import { type LinkedRef } from "#services/support/linked_refs";
import { holidayIndex, isOpenAt, nextOpeningAt } from "#services/support/sla_calendar";
import { expectedFirstReplyAt, loadSlaRuntime, policyFor } from "#services/support/sla_service";
import {
    loadActiveIncidents,
    loadSlaContext,
    loadSnippets,
    loadStats,
    loadTopics,
    type SupportIncidentView,
    type SupportTopic,
} from "#services/support/support_catalog";
import { visibleTickets, type SupportViewer } from "#services/support/ticket_access";
import {
    ATTACHMENT_MIME_ALLOWLIST,
    priorityForImpact,
    SUPPORT_LIMITS,
    TICKET_IMPACTS,
    type TicketImpact,
} from "#services/support/ticket_rules";
import { inferTopic, rankSnippets } from "#services/support/topic_inference";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * What the start flow reads before and while a member writes (`docs/support.md` §2 "Start flow",
 * §5 `admin.support.meta` / `suggest`): topics, the impact cards with this plan's reply targets and a
 * concrete first-reply time, the published hours and whether the team is in now, active incidents,
 * the limits; then, as the member types, the inferred topic, help snippets, matching incidents and
 * open tickets that look like the same problem.
 */

/** The smallest sample the expected-reply median is shown for; below it the policy target is phrased softly. */
export const STATS_MIN_SAMPLE = 5;

const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null);

export interface IncidentPayload {
    id: number;
    title: string;
    body: string;
    status: string;
    affected_categories: string[];
    started_at: string;
    updated_at: string;
    latest_update: { status: string; body: string; created_at: string } | null;
    subscribed: boolean;
}

function incidentPayload(incident: SupportIncidentView, subscribed: Set<number>): IncidentPayload {
    return {
        id: incident.id,
        title: incident.title,
        body: incident.body,
        status: incident.status,
        affected_categories: incident.affectedCategories,
        started_at: incident.startedAt.toISOString(),
        updated_at: incident.updatedAt.toISOString(),
        latest_update: incident.latestUpdate
            ? {
                  status: incident.latestUpdate.status,
                  body: incident.latestUpdate.body,
                  created_at: incident.latestUpdate.createdAt.toISOString(),
              }
            : null,
        subscribed: subscribed.has(incident.id),
    };
}

async function subscribedIncidents(userId: number): Promise<Set<number>> {
    const rows = await SupportIncidentSubscription.query()
        .where("tenant_id", String(currentTenantId()))
        .where("user_id", userId)
        .select("incident_id");
    return new Set(rows.map((row) => Number(row.incidentId)));
}

function topicPayload(topic: SupportTopic) {
    return {
        key: topic.key,
        name: topic.name,
        icon: topic.icon,
        default_priority: topic.defaultPriority,
        fields: topic.fields.map((field) => ({ key: field.key, kind: field.kind, label: field.label, required: field.required })),
    };
}

/** `GET /admin/support/meta`. */
export async function supportMeta(viewer: SupportViewer) {
    const trx = currentTrx();
    const at = new Date();
    const topics = await loadTopics(trx);
    const context = await loadSlaContext(trx);
    const runtime = await loadSlaRuntime(trx, currentTenantId());
    const stats = await loadStats(trx);
    const incidents = await loadActiveIncidents(trx);
    const subscribed = await subscribedIncidents(viewer.userId);
    const index = holidayIndex(context.holidays);
    const today = DateTime.fromJSDate(at).setZone("Asia/Tehran").toISODate()!;
    const horizon = DateTime.fromJSDate(at).setZone("Asia/Tehran").plus({ days: 60 }).toISODate()!;
    return {
        topics: topics.map(topicPayload),
        impacts: TICKET_IMPACTS.map((impact: TicketImpact) => {
            const priority = priorityForImpact(impact);
            const policy = policyFor(runtime, priority);
            const stat = stats.find((row) => row.priority === priority);
            return {
                impact,
                priority,
                first_response_minutes: policy?.firstResponseMin ?? null,
                clock: policy?.clock ?? null,
                expected_first_reply_at: iso(expectedFirstReplyAt(runtime, priority, at)),
                typical_first_response_minutes: stat && stat.sampleSize >= STATS_MIN_SAMPLE ? stat.medianFirstResponseMin : null,
            };
        }),
        hours: {
            timezone: context.calendar.timezone,
            weekly: context.calendar.weekly,
            half_day_end: context.calendar.halfDayEnd,
            open_now: isOpenAt(at, context.calendar, index),
            next_open_at: iso(nextOpeningAt(at, context.calendar, index)),
            upcoming_holidays: context.holidays
                .filter((holiday) => holiday.date >= today && holiday.date <= horizon)
                .map((holiday) => ({ date: holiday.date, title: holiday.title, half_day: holiday.halfDay })),
        },
        incidents: incidents.map((incident) => incidentPayload(incident, subscribed)),
        limits: {
            subject_max: SUPPORT_LIMITS.subjectMax,
            body_min: SUPPORT_LIMITS.bodyMin,
            body_max: SUPPORT_LIMITS.bodyMax,
            attachments_per_message: SUPPORT_LIMITS.attachmentsPerMessage,
            attachment_max_bytes: SUPPORT_LIMITS.attachmentMaxBytes,
            attachment_types: [...ATTACHMENT_MIME_ALLOWLIST],
            cc_max: SUPPORT_LIMITS.ccMax,
            linked_refs_max: SUPPORT_LIMITS.linkedRefsMax,
            undo_window_seconds: SUPPORT_LIMITS.undoWindowSeconds,
            access_grant_hours: SUPPORT_LIMITS.accessGrantHours,
            csat_change_days: SUPPORT_LIMITS.csatChangeDays,
            tickets_per_member_per_day: SUPPORT_LIMITS.ticketsPerMemberPerDay,
        },
        view_all: viewer.viewAll,
    };
}

/** How far back the duplicate guard looks for the member's own tickets on the same topic. */
const DUPLICATE_LOOKBACK_DAYS = 7;

/** `GET /admin/support/suggest`. */
export async function supportSuggest(
    viewer: SupportViewer,
    input: { q: string; category: string | null; ref: LinkedRef | null; route: string | null },
): Promise<{
    inferred: ReturnType<typeof inferTopic>;
    snippets: Array<{ id: number; title: string; body: string; category_key: string | null }>;
    incidents: IncidentPayload[];
    duplicates: SupportTicket[];
}> {
    const trx = currentTrx();
    const topics = await loadTopics(trx);
    const snippets = await loadSnippets(trx);
    const incidents = await loadActiveIncidents(trx);
    const subscribed = await subscribedIncidents(viewer.userId);
    const inferred = inferTopic(input.q, input.route, topics);
    const category = input.category ?? inferred.key;
    const ranked = rankSnippets(input.q, input.route, category, snippets);
    const matchingIncidents = incidents.filter(
        (incident) =>
            incident.affectedCategories.length === 0 || (category !== null && incident.affectedCategories.includes(category)),
    );

    const duplicates = visibleTickets(viewer)
        .whereNotIn("support_tickets.status", ["solved", "closed"])
        .where("support_tickets.spam", false)
        .where((scope) => {
            if (input.ref) {
                scope.orWhereRaw("support_tickets.linked_refs @> ?::jsonb", [
                    JSON.stringify([{ kind: input.ref.kind, id: input.ref.id }]),
                ]);
            }
            if (category) {
                scope.orWhere((same) =>
                    same
                        .where("support_tickets.category_key", category)
                        .where("support_tickets.requester_user_id", viewer.userId)
                        .where(
                            "support_tickets.created_at",
                            ">",
                            DateTime.utc().minus({ days: DUPLICATE_LOOKBACK_DAYS }).toSQL()!,
                        ),
                );
            }
        })
        .orderBy("support_tickets.last_message_at", "desc")
        .limit(3);

    return {
        inferred,
        snippets: ranked.map((snippet) => ({
            id: snippet.id,
            title: snippet.title,
            body: snippet.body,
            category_key: snippet.categoryKey,
        })),
        incidents: matchingIncidents.map((incident) => incidentPayload(incident, subscribed)),
        duplicates: input.ref || category ? await duplicates : [],
    };
}

/** `POST /admin/support/deflections`: «مشکلم حل شد» on a snippet or an incident, for the deflection metric. */
export async function recordDeflection(
    userId: number,
    input: { snippetId: number | null; incidentId: number | null; categoryKey: string | null; query: string | null },
): Promise<SupportDeflection> {
    const trx = currentTrx();
    const snippet = input.snippetId
        ? await trx.from("support_help_snippets").where("id", input.snippetId).select("id").first()
        : null;
    const incident = input.incidentId
        ? await trx.from("support_incidents").where("id", input.incidentId).select("id").first()
        : null;
    return SupportDeflection.create({
        userId,
        snippetId: snippet ? input.snippetId : null,
        incidentId: incident ? input.incidentId : null,
        categoryKey: input.categoryKey ? input.categoryKey.slice(0, 32) : null,
        queryText: [...(input.query ?? "").trim()].slice(0, 500).join(""),
    });
}

/** Follows an active incident (idempotent). `null` when there is no such active incident. */
export async function subscribeIncident(userId: number, incidentId: number): Promise<{ created: boolean } | null> {
    const trx = currentTrx();
    const incident = (await trx
        .from("support_incidents")
        .where("id", incidentId)
        .whereNot("status", "resolved")
        .select("id")
        .first()) as {
        id: number;
    } | null;
    if (!incident) return null;
    const existing = await SupportIncidentSubscription.query()
        .where("tenant_id", String(currentTenantId()))
        .where("incident_id", incidentId)
        .where("user_id", userId)
        .first();
    if (existing) return { created: false };
    await SupportIncidentSubscription.create({ incidentId, userId });
    return { created: true };
}

/** Stop following an incident. Idempotent: `removed: false` when the caller wasn't following it. */
export async function unsubscribeIncident(userId: number, incidentId: number): Promise<{ removed: boolean }> {
    const removed = await SupportIncidentSubscription.query()
        .where("tenant_id", String(currentTenantId()))
        .where("incident_id", incidentId)
        .where("user_id", userId)
        .delete();
    return { removed: Number(Array.isArray(removed) ? removed[0] : removed) > 0 };
}
