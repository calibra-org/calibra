import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import type { CategoryField, LocalizedName } from "#services/support/defaults";
import { type BusinessCalendar, DEFAULT_BUSINESS_CALENDAR, type Holiday, WEEKDAYS } from "#services/support/sla_calendar";
import type { SlaClock, SlaContext, SlaPolicy } from "#services/support/sla_policy";
import { isTicketPriority, type IncidentStatus, type TicketPriority } from "#services/support/ticket_rules";

/**
 * Reads of Raayti Support's global control-plane tables (`docs/support.md` §4 "Global tables"):
 * topics, the business calendar and holidays, the SLA matrix, help snippets, active incidents and
 * the expected-reply stats. They have no RLS and the runtime role may read them, so a shop request
 * passes its own request transaction (never a second pool connection while it holds one); the
 * console and jobs pass `postgres_admin`.
 */

/** A topic «موضوع» as the dashboard and the inference read it. */
export interface SupportTopic {
    id: number;
    key: string;
    name: LocalizedName;
    icon: string;
    keywords: string[];
    routePrefixes: string[];
    fields: CategoryField[];
    defaultTeam: string | null;
    defaultPriority: TicketPriority;
    position: number;
}

/** A curated help snippet (deflection content). */
export interface SupportSnippet {
    id: number;
    categoryKey: string | null;
    title: string;
    body: string;
    keywords: string[];
    routePrefix: string | null;
    position: number;
}

/** A platform incident with its latest public update. */
export interface SupportIncidentView {
    id: number;
    title: string;
    body: string;
    status: IncidentStatus;
    affectedCategories: string[];
    startedAt: Date;
    resolvedAt: Date | null;
    updatedAt: Date;
    latestUpdate: { status: IncidentStatus; body: string; createdAt: Date } | null;
}

/** The daily expected-reply median for one priority (`support_stats`). */
export interface SupportStatRow {
    priority: TicketPriority;
    medianFirstResponseMin: number | null;
    sampleSize: number;
}

const asDate = (value: unknown): Date => (value instanceof Date ? value : new Date(String(value)));

const asStrings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

function localized(value: unknown): LocalizedName {
    const raw = (value ?? {}) as Partial<LocalizedName>;
    const fa = typeof raw.fa === "string" ? raw.fa : "";
    const en = typeof raw.en === "string" ? raw.en : fa;
    return { fa: fa || en, en };
}

function topicFields(value: unknown): CategoryField[] {
    if (!Array.isArray(value)) return [];
    const out: CategoryField[] = [];
    for (const raw of value as Array<Partial<CategoryField>>) {
        if (!raw || typeof raw.key !== "string" || typeof raw.kind !== "string") continue;
        out.push({ key: raw.key, kind: raw.kind, label: localized(raw.label), required: raw.required === true });
    }
    return out.slice(0, 3);
}

/** Active topics, in their drag order. */
export async function loadTopics(client: QueryClientContract, opts: { includeInactive?: boolean } = {}): Promise<SupportTopic[]> {
    const query = client.from("support_categories").orderBy([
        { column: "position", order: "asc" },
        { column: "id", order: "asc" },
    ]);
    if (!opts.includeInactive) query.where("active", true);
    const rows = (await query.select(
        "id",
        "key",
        "name",
        "icon",
        "keywords",
        "route_prefixes",
        "fields",
        "default_team",
        "default_priority",
        "position",
    )) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
        id: Number(row.id),
        key: String(row.key),
        name: localized(row.name),
        icon: String(row.icon ?? "life-buoy"),
        keywords: asStrings(row.keywords),
        routePrefixes: asStrings(row.route_prefixes),
        fields: topicFields(row.fields),
        defaultTeam: (row.default_team as string | null) ?? null,
        defaultPriority: isTicketPriority(row.default_priority) ? row.default_priority : "normal",
        position: Number(row.position ?? 0),
    }));
}

/** The business calendar row, else the owner's default hours. */
export async function loadCalendar(client: QueryClientContract): Promise<BusinessCalendar> {
    const row = (await client
        .from("support_business_calendar")
        .where("id", 1)
        .select("timezone", "utc_offset_minutes", "weekly", "half_day_end")
        .first()) as { timezone: string; utc_offset_minutes: number; weekly: unknown; half_day_end: string } | null;
    if (!row) return DEFAULT_BUSINESS_CALENDAR;
    const weekly = { ...DEFAULT_BUSINESS_CALENDAR.weekly };
    const raw = (row.weekly ?? {}) as Record<string, unknown>;
    for (const day of WEEKDAYS) {
        const windows = raw[day];
        if (Array.isArray(windows)) {
            weekly[day] = windows
                .filter(
                    (w): w is { start: string; end: string } => !!w && typeof w.start === "string" && typeof w.end === "string",
                )
                .map((w) => ({ start: w.start, end: w.end }));
        }
    }
    return {
        timezone: row.timezone || DEFAULT_BUSINESS_CALENDAR.timezone,
        utcOffsetMinutes: Number(row.utc_offset_minutes ?? DEFAULT_BUSINESS_CALENDAR.utcOffsetMinutes),
        weekly,
        halfDayEnd: row.half_day_end || DEFAULT_BUSINESS_CALENDAR.halfDayEnd,
    };
}

/** Holidays from a month ago through two years ahead (every due time and reminder falls inside). */
export async function loadHolidays(client: QueryClientContract): Promise<Array<Holiday & { title: string }>> {
    const rows = (await client
        .from("support_holidays")
        .whereRaw("date >= (now() at time zone 'Asia/Tehran')::date - 31")
        .whereRaw("date <= (now() at time zone 'Asia/Tehran')::date + 731")
        .orderBy("date", "asc")
        .select(client.raw("to_char(date, 'YYYY-MM-DD') as date"), "half_day", "title")) as Array<{
        date: string;
        half_day: boolean;
        title: string;
    }>;
    return rows.map((row) => ({ date: row.date, halfDay: row.half_day === true, title: row.title }));
}

/** The calendar and holidays every due computation needs. */
export async function loadSlaContext(
    client: QueryClientContract,
): Promise<{ calendar: SlaContext["calendar"]; holidays: Array<Holiday & { title: string }> }> {
    const calendar = await loadCalendar(client);
    const holidays = await loadHolidays(client);
    return { calendar, holidays };
}

/** The whole SLA matrix. */
export async function loadPolicies(client: QueryClientContract): Promise<SlaPolicy[]> {
    const rows = (await client
        .from("support_sla_policies")
        .select("id", "plan_tier", "priority", "first_response_min", "next_response_min", "resolution_min", "clock")) as Array<
        Record<string, unknown>
    >;
    return rows
        .filter((row) => isTicketPriority(row.priority))
        .map((row) => ({
            id: Number(row.id),
            planTier: String(row.plan_tier),
            priority: row.priority as TicketPriority,
            firstResponseMin: Number(row.first_response_min),
            nextResponseMin: Number(row.next_response_min),
            resolutionMin: Number(row.resolution_min),
            clock: (row.clock === "calendar" ? "calendar" : "business") as SlaClock,
        }));
}

/** The shop's plan key (the SLA tier), or `null` for a shop without a plan row. */
export async function planTierOf(client: QueryClientContract, tenantId: bigint | number | string): Promise<string | null> {
    const row = (await client
        .from("tenants as t")
        .leftJoin("plans as p", "p.id", "t.plan_id")
        .where("t.id", String(tenantId))
        .select("p.key")
        .first()) as { key: string | null } | null;
    return row?.key ?? null;
}

/** Active help snippets. */
export async function loadSnippets(client: QueryClientContract): Promise<SupportSnippet[]> {
    const rows = (await client
        .from("support_help_snippets")
        .where("active", true)
        .orderBy([
            { column: "position", order: "asc" },
            { column: "id", order: "asc" },
        ])
        .select("id", "category_key", "title", "body", "keywords", "route_prefix", "position")) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
        id: Number(row.id),
        categoryKey: (row.category_key as string | null) ?? null,
        title: String(row.title),
        body: String(row.body),
        keywords: asStrings(row.keywords),
        routePrefix: (row.route_prefix as string | null) ?? null,
        position: Number(row.position ?? 0),
    }));
}

/** Incidents not yet resolved, newest first, each with its latest update. */
export async function loadActiveIncidents(client: QueryClientContract): Promise<SupportIncidentView[]> {
    const rows = (await client
        .from("support_incidents")
        .whereNot("status", "resolved")
        .orderBy("started_at", "desc")
        .limit(10)
        .select("id", "title", "body", "status", "affected_categories", "started_at", "resolved_at", "updated_at")) as Array<
        Record<string, unknown>
    >;
    return attachLatestUpdates(client, rows);
}

/** One incident (any status), or `null`. */
export async function loadIncident(client: QueryClientContract, id: number): Promise<SupportIncidentView | null> {
    const rows = (await client
        .from("support_incidents")
        .where("id", id)
        .select("id", "title", "body", "status", "affected_categories", "started_at", "resolved_at", "updated_at")) as Array<
        Record<string, unknown>
    >;
    const [incident] = await attachLatestUpdates(client, rows);
    return incident ?? null;
}

async function attachLatestUpdates(
    client: QueryClientContract,
    rows: Array<Record<string, unknown>>,
): Promise<SupportIncidentView[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => Number(row.id));
    const updates = (await client
        .from("support_incident_updates")
        .whereIn("incident_id", ids)
        .orderBy("created_at", "desc")
        .orderBy("id", "desc")
        .select("incident_id", "status", "body", "created_at")) as Array<{
        incident_id: number | string;
        status: IncidentStatus;
        body: string;
        created_at: Date | string;
    }>;
    const latest = new Map<number, SupportIncidentView["latestUpdate"]>();
    for (const update of updates) {
        const id = Number(update.incident_id);
        if (!latest.has(id)) latest.set(id, { status: update.status, body: update.body, createdAt: asDate(update.created_at) });
    }
    return rows.map((row) => ({
        id: Number(row.id),
        title: String(row.title),
        body: String(row.body ?? ""),
        status: row.status as IncidentStatus,
        affectedCategories: asStrings(row.affected_categories),
        startedAt: asDate(row.started_at),
        resolvedAt: row.resolved_at ? asDate(row.resolved_at) : null,
        updatedAt: asDate(row.updated_at),
        latestUpdate: latest.get(Number(row.id)) ?? null,
    }));
}

/** The expected-reply medians per priority. */
export async function loadStats(client: QueryClientContract): Promise<SupportStatRow[]> {
    const rows = (await client.from("support_stats").select("priority", "median_first_response_min", "sample_size")) as Array<
        Record<string, unknown>
    >;
    return rows
        .filter((row) => isTicketPriority(row.priority))
        .map((row) => ({
            priority: row.priority as TicketPriority,
            medianFirstResponseMin: row.median_first_response_min === null ? null : Number(row.median_first_response_min),
            sampleSize: Number(row.sample_size ?? 0),
        }));
}
