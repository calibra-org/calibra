import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { PlatformError } from "#exceptions/platform_error";
import { avatarUrls } from "#services/avatar_storage";
import { PlatformAudit } from "#services/platform/platform_audit";
import { macroActions, operatorOf } from "#services/support/console_ticket_service";
import { savedFilters } from "#services/support/console_tickets";
import { FALLBACK_CATEGORY_KEY, FALLBACK_TEAM_KEY } from "#services/support/defaults";
import { admin } from "#services/support/operator_context";
import { type BusinessCalendar, calendarProblems, WEEKDAYS } from "#services/support/sla_calendar";
import { loadCalendar } from "#services/support/support_catalog";

/**
 * Raayti Support's console settings (`docs/support.md` §3, §5 "Configuration"): macros and saved views
 * (personal for anyone, shared for the console owner), and the owner-only catalog: topics
 * (drag-ordered), teams and their members, the SLA matrix, the business calendar, holidays and help
 * snippets. All global tables on `postgres_admin`. Every write is audited on the platform log; a PATCH
 * that changes nothing writes nothing (`changed: false`).
 */

const iso = (value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const UNIQUE_VIOLATION = "23505";
const FK_VIOLATION = "23503";

function notFound(what: string): PlatformError {
    return new PlatformError(404, `E_SUPPORT_${what.toUpperCase()}_NOT_FOUND`, "Not found");
}

/** 403 `E_PLATFORM_ROLE`: shared settings belong to the console owner. */
export function ownerRequired(): PlatformError {
    return new PlatformError(403, "E_PLATFORM_ROLE", "Only the console owner can change this", { required: "owner" });
}

function isOwner(ctx: HttpContext): boolean {
    return ctx.platformUser?.role === "owner";
}

/** Same JSON = same value (order-sensitive arrays, key-sorted objects). */
function same(a: unknown, b: unknown): boolean {
    const norm = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(norm);
        if (value instanceof Date) return value.toISOString();
        if (value && typeof value === "object") {
            return Object.fromEntries(
                Object.keys(value as object)
                    .sort()
                    .map((key) => [key, norm((value as Record<string, unknown>)[key])]),
            );
        }
        return value ?? null;
    };
    return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/** The columns of `patch` whose value differs from `row` (jsonb columns compared as JSON). */
function changedColumns(row: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        if (!same(row[key], value)) out[key] = value;
    }
    return out;
}

/** JSON columns are written stringified (node-pg would send a JS array as a Postgres array). */
function jsonCols(values: Record<string, unknown>, cols: readonly string[]): Record<string, unknown> {
    const out = { ...values };
    for (const col of cols) if (col in out && out[col] !== undefined) out[col] = JSON.stringify(out[col]);
    return out;
}

function translateDbError(error: unknown, what: string): never {
    const code = (error as { code?: string }).code;
    if (code === UNIQUE_VIOLATION) throw new PlatformError(409, `E_SUPPORT_${what.toUpperCase()}_TAKEN`, "Already exists");
    if (code === FK_VIOLATION) throw new PlatformError(422, `E_SUPPORT_${what.toUpperCase()}_REFERENCE`, "Unknown reference");
    throw error;
}

interface CrudSpec {
    table: string;
    entity: string;
    what: string;
    json?: readonly string[];
}

async function writeRow(
    ctx: HttpContext,
    spec: CrudSpec,
    id: number,
    patch: Record<string, unknown>,
    guard?: (row: Record<string, unknown>) => void,
): Promise<{ row: Record<string, unknown>; changed: boolean }> {
    return admin().transaction(async (trx) => {
        const row = (await trx.from(spec.table).where("id", id).forUpdate().first()) as Record<string, unknown> | null;
        if (!row) throw notFound(spec.what);
        guard?.(row);
        const diff = changedColumns(row, patch);
        if (Object.keys(diff).length === 0) return { row, changed: false };
        try {
            await trx
                .from(spec.table)
                .where("id", id)
                .update({
                    ...jsonCols(diff, spec.json ?? []),
                    ...(row.updated_at !== undefined ? { updated_at: new Date() } : {}),
                });
        } catch (error) {
            translateDbError(error, spec.what);
        }
        await PlatformAudit.record(
            ctx,
            { action: `support.${spec.what}.update`, entityKind: spec.entity, entityId: id, payload: { to: diff } },
            trx,
        );
        const fresh = (await trx.from(spec.table).where("id", id).first()) as Record<string, unknown>;
        return { row: fresh, changed: true };
    });
}

async function insertRow(ctx: HttpContext, spec: CrudSpec, values: Record<string, unknown>): Promise<Record<string, unknown>> {
    return admin().transaction(async (trx) => {
        let row: Record<string, unknown>;
        try {
            [row] = (await trx
                .table(spec.table)
                .insert(jsonCols(values, spec.json ?? []))
                .returning("*")) as Array<Record<string, unknown>>;
        } catch (error) {
            translateDbError(error, spec.what);
        }
        await PlatformAudit.record(
            ctx,
            { action: `support.${spec.what}.create`, entityKind: spec.entity, entityId: Number(row!.id), payload: values },
            trx,
        );
        return row!;
    });
}

async function deleteRow(
    ctx: HttpContext,
    spec: CrudSpec,
    id: number,
    guard?: (row: Record<string, unknown>, trx: TransactionClientContract) => Promise<void> | void,
): Promise<void> {
    await admin().transaction(async (trx) => {
        const row = (await trx.from(spec.table).where("id", id).forUpdate().first()) as Record<string, unknown> | null;
        if (!row) throw notFound(spec.what);
        await guard?.(row, trx);
        try {
            await trx.from(spec.table).where("id", id).delete();
        } catch (error) {
            translateDbError(error, spec.what);
        }
        await PlatformAudit.record(ctx, { action: `support.${spec.what}.delete`, entityKind: spec.entity, entityId: id }, trx);
    });
}

/* Macros ------------------------------------------------------------------------------------- */

const MACROS: CrudSpec = { table: "support_macros", entity: "support_macro", what: "macro", json: ["actions"] };

export function macroPayload(row: Record<string, unknown>) {
    return {
        id: Number(row.id),
        key: row.key === null ? null : String(row.key),
        title: String(row.title),
        body: String(row.body),
        category_key: row.category_key === null ? null : String(row.category_key),
        owner_platform_user_id: row.owner_platform_user_id === null ? null : Number(row.owner_platform_user_id),
        shared: row.owner_platform_user_id === null,
        actions: macroActions(row.actions),
        usage_count: Number(row.usage_count ?? 0),
        position: Number(row.position ?? 0),
        active: row.active === true,
        updated_at: iso(row.updated_at),
    };
}

/** Shared macros and the caller's own, grouped by topic in the UI; `q` folds over title and body. */
export async function listMacros(ctx: HttpContext, filter: { q?: string; category?: string; includeInactive?: boolean }) {
    const me = operatorOf(ctx).id;
    const query = admin()
        .from("support_macros")
        .where((scope) => scope.whereNull("owner_platform_user_id").orWhere("owner_platform_user_id", me))
        .orderBy([
            { column: "position", order: "asc" },
            { column: "usage_count", order: "desc" },
            { column: "id", order: "asc" },
        ]);
    if (!filter.includeInactive) query.where("active", true);
    if (filter.category) query.where("category_key", filter.category);
    if (filter.q?.trim()) {
        const like = `%${filter.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        query.where((scope) => scope.whereILike("title", like).orWhereILike("body", like));
    }
    return ((await query.select("*")) as Array<Record<string, unknown>>).map(macroPayload);
}

export interface MacroInput {
    title?: string;
    body?: string;
    categoryKey?: string | null;
    shared?: boolean;
    actions?: unknown;
    position?: number;
    active?: boolean;
}

function assertMacroWriter(ctx: HttpContext, row: Record<string, unknown> | null, shared: boolean): void {
    const me = Number(ctx.platformUser!.id);
    const ownerId = row ? (row.owner_platform_user_id === null ? null : Number(row.owner_platform_user_id)) : null;
    if (row && ownerId !== null && ownerId !== me) throw notFound("macro");
    if ((shared || (row && ownerId === null)) && !isOwner(ctx)) throw ownerRequired();
}

export async function createMacro(ctx: HttpContext, input: MacroInput & { title: string; body: string }) {
    const shared = input.shared ?? false;
    assertMacroWriter(ctx, null, shared);
    const row = await insertRow(ctx, MACROS, {
        title: input.title.trim(),
        body: input.body,
        category_key: input.categoryKey ?? null,
        owner_platform_user_id: shared ? null : operatorOf(ctx).id,
        actions: macroActions(input.actions),
        position: input.position ?? 0,
        active: input.active ?? true,
    });
    return macroPayload(row);
}

export async function updateMacro(ctx: HttpContext, id: number, input: MacroInput) {
    const { row, changed } = await writeRow(
        ctx,
        MACROS,
        id,
        {
            title: input.title?.trim(),
            body: input.body,
            category_key: input.categoryKey,
            actions: input.actions === undefined ? undefined : macroActions(input.actions),
            position: input.position,
            active: input.active,
        },
        (current) => assertMacroWriter(ctx, current, false),
    );
    return { data: macroPayload(row), changed };
}

export async function deleteMacro(ctx: HttpContext, id: number) {
    await deleteRow(ctx, MACROS, id, (row) => assertMacroWriter(ctx, row, false));
}

/* Saved views -------------------------------------------------------------------------------- */

const VIEWS: CrudSpec = { table: "support_saved_views", entity: "support_saved_view", what: "view", json: ["filters"] };

export function viewPayload(row: Record<string, unknown>) {
    return {
        id: Number(row.id),
        name: String(row.name),
        owner_platform_user_id: row.owner_platform_user_id === null ? null : Number(row.owner_platform_user_id),
        shared: row.owner_platform_user_id === null,
        filters: savedFilters(row.filters),
        position: Number(row.position ?? 0),
    };
}

export async function listViews(ctx: HttpContext) {
    const me = operatorOf(ctx).id;
    const rows = (await admin()
        .from("support_saved_views")
        .where((scope) => scope.whereNull("owner_platform_user_id").orWhere("owner_platform_user_id", me))
        .orderBy([
            { column: "position", order: "asc" },
            { column: "id", order: "asc" },
        ])
        .select("*")) as Array<Record<string, unknown>>;
    return rows.map(viewPayload);
}

/** A saved view the caller may use, or `null`. */
export async function findView(ctx: HttpContext, id: number) {
    const me = operatorOf(ctx).id;
    const row = (await admin()
        .from("support_saved_views")
        .where("id", id)
        .where((scope) => scope.whereNull("owner_platform_user_id").orWhere("owner_platform_user_id", me))
        .first()) as Record<string, unknown> | null;
    return row ? viewPayload(row) : null;
}

function assertViewWriter(ctx: HttpContext, row: Record<string, unknown> | null, shared: boolean): void {
    const me = Number(ctx.platformUser!.id);
    const ownerId = row ? (row.owner_platform_user_id === null ? null : Number(row.owner_platform_user_id)) : null;
    if (row && ownerId !== null && ownerId !== me) throw notFound("view");
    if ((shared || (row && ownerId === null)) && !isOwner(ctx)) throw ownerRequired();
}

export async function createView(
    ctx: HttpContext,
    input: { name: string; filters: unknown; shared?: boolean; position?: number },
) {
    const shared = input.shared ?? false;
    assertViewWriter(ctx, null, shared);
    const row = await insertRow(ctx, VIEWS, {
        name: input.name.trim(),
        owner_platform_user_id: shared ? null : operatorOf(ctx).id,
        filters: savedFilters(input.filters),
        position: input.position ?? 0,
    });
    return viewPayload(row);
}

export async function updateView(ctx: HttpContext, id: number, input: { name?: string; filters?: unknown; position?: number }) {
    const { row, changed } = await writeRow(
        ctx,
        VIEWS,
        id,
        {
            name: input.name?.trim(),
            filters: input.filters === undefined ? undefined : savedFilters(input.filters),
            position: input.position,
        },
        (current) => assertViewWriter(ctx, current, false),
    );
    return { data: viewPayload(row), changed };
}

export async function deleteView(ctx: HttpContext, id: number) {
    await deleteRow(ctx, VIEWS, id, (row) => assertViewWriter(ctx, row, false));
}

/* Topics (categories) ------------------------------------------------------------------------ */

const CATEGORIES: CrudSpec = {
    table: "support_categories",
    entity: "support_category",
    what: "category",
    json: ["name", "fields"],
};

export function categoryPayload(row: Record<string, unknown>) {
    const name = (row.name ?? {}) as { fa?: string; en?: string };
    return {
        id: Number(row.id),
        key: String(row.key),
        name: { fa: String(name.fa ?? ""), en: String(name.en ?? name.fa ?? "") },
        icon: String(row.icon ?? "life-buoy"),
        keywords: (row.keywords as string[] | null) ?? [],
        route_prefixes: (row.route_prefixes as string[] | null) ?? [],
        fields: Array.isArray(row.fields) ? row.fields : [],
        default_team: row.default_team === null ? null : String(row.default_team),
        default_priority: String(row.default_priority),
        position: Number(row.position ?? 0),
        active: row.active === true,
    };
}

export async function listCategories() {
    const rows = (await admin()
        .from("support_categories")
        .orderBy([
            { column: "position", order: "asc" },
            { column: "id", order: "asc" },
        ])
        .select("*")) as Array<Record<string, unknown>>;
    return rows.map(categoryPayload);
}

export interface CategoryInput {
    key?: string;
    name?: { fa: string; en?: string };
    icon?: string;
    keywords?: string[];
    routePrefixes?: string[];
    fields?: unknown[];
    defaultTeam?: string | null;
    defaultPriority?: string;
    active?: boolean;
}

function categoryValues(input: CategoryInput): Record<string, unknown> {
    return {
        name: input.name ? { fa: input.name.fa.trim(), en: (input.name.en ?? "").trim() || input.name.fa.trim() } : undefined,
        icon: input.icon,
        keywords: input.keywords?.map((k) => k.trim()).filter(Boolean),
        route_prefixes: input.routePrefixes?.map((k) => k.trim()).filter(Boolean),
        fields: input.fields?.slice(0, 3),
        default_team: input.defaultTeam,
        default_priority: input.defaultPriority,
        active: input.active,
    };
}

export async function createCategory(
    ctx: HttpContext,
    input: CategoryInput & { key: string; name: { fa: string; en?: string } },
) {
    const max = (await admin().from("support_categories").max("position as p").first()) as { p: number | null } | null;
    const values = Object.fromEntries(Object.entries(categoryValues(input)).filter(([, v]) => v !== undefined));
    const row = await insertRow(ctx, CATEGORIES, { key: input.key, ...values, position: Number(max?.p ?? 0) + 1 });
    return categoryPayload(row);
}

export async function updateCategory(ctx: HttpContext, id: number, input: CategoryInput) {
    const { row, changed } = await writeRow(ctx, CATEGORIES, id, categoryValues(input));
    return { data: categoryPayload(row), changed };
}

/** The fallback topic «سایر» cannot go; a topic in use is deactivated instead (409). */
export async function deleteCategory(ctx: HttpContext, id: number) {
    await deleteRow(ctx, CATEGORIES, id, async (row, trx) => {
        if (row.key === FALLBACK_CATEGORY_KEY)
            throw new PlatformError(409, "E_SUPPORT_CATEGORY_FALLBACK", "The fallback topic can't be deleted");
        const used = await trx.from("support_tickets").where("category_key", String(row.key)).select("id").first();
        if (used) throw new PlatformError(409, "E_SUPPORT_CATEGORY_IN_USE", "Tickets use this topic; deactivate it instead");
    });
}

/** Drag-and-drop order: `ids` in their new order (every topic, once). */
export async function reorderCategories(ctx: HttpContext, ids: number[]): Promise<{ changed: boolean }> {
    return admin().transaction(async (trx) => {
        const rows = (await trx.from("support_categories").forUpdate().select("id", "position")) as Array<{
            id: number | string;
            position: number;
        }>;
        const known = new Set(rows.map((row) => Number(row.id)));
        if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
            throw new PlatformError(422, "E_SUPPORT_REORDER", "Send every topic exactly once");
        }
        const current = new Map(rows.map((row) => [Number(row.id), Number(row.position)]));
        const moved = ids.filter((id, index) => current.get(id) !== index + 1);
        if (moved.length === 0) return { changed: false };
        for (const [index, id] of ids.entries()) {
            if (current.get(id) !== index + 1)
                await trx
                    .from("support_categories")
                    .where("id", id)
                    .update({ position: index + 1, updated_at: new Date() });
        }
        await PlatformAudit.record(
            ctx,
            { action: "support.category.reorder", entityKind: "support_category", payload: { ids } },
            trx,
        );
        return { changed: true };
    });
}

/* Teams ------------------------------------------------------------------------------------- */

const TEAMS: CrudSpec = { table: "support_teams", entity: "support_team", what: "team", json: ["name"] };

export async function listTeams() {
    const teams = (await admin()
        .from("support_teams")
        .orderBy([
            { column: "position", order: "asc" },
            { column: "id", order: "asc" },
        ])
        .select("*")) as Array<Record<string, unknown>>;
    const members = (await admin()
        .from("support_team_members as m")
        .join("platform_users as p", "p.id", "m.platform_user_id")
        .leftJoin("platform_operator_availability as a", "a.platform_user_id", "m.platform_user_id")
        .whereNull("p.deleted_at")
        .orderBy("m.id", "asc")
        .select("m.team_id", "m.platform_user_id", "m.is_lead", "p.name", "a.away")) as Array<Record<string, unknown>>;
    return teams.map((team) => teamPayload(team, members));
}

function teamPayload(team: Record<string, unknown>, members: Array<Record<string, unknown>>) {
    const name = (team.name ?? {}) as { fa?: string; en?: string };
    return {
        id: Number(team.id),
        key: String(team.key),
        name: { fa: String(name.fa ?? ""), en: String(name.en ?? name.fa ?? "") },
        position: Number(team.position ?? 0),
        active: team.active === true,
        members: members
            .filter((m) => Number(m.team_id) === Number(team.id))
            .map((m) => ({
                platform_user_id: Number(m.platform_user_id),
                name: String(m.name),
                is_lead: m.is_lead === true,
                away: m.away === true,
            })),
    };
}

async function teamById(id: number) {
    const teams = await listTeams();
    const team = teams.find((t) => t.id === id);
    if (!team) throw notFound("team");
    return team;
}

export interface TeamInput {
    key?: string;
    name?: { fa: string; en?: string };
    active?: boolean;
    position?: number;
    members?: Array<{ platform_user_id: number; is_lead?: boolean }>;
}

/** Replaces a team's members when `members` is sent; same list = no write. */
async function syncMembers(
    ctx: HttpContext,
    trx: TransactionClientContract,
    teamId: number,
    members: NonNullable<TeamInput["members"]>,
): Promise<boolean> {
    const wanted = new Map<number, boolean>();
    for (const m of members) wanted.set(m.platform_user_id, m.is_lead === true);
    if (wanted.size > 0) {
        const live = (await trx
            .from("platform_users")
            .whereIn("id", [...wanted.keys()])
            .whereNull("deleted_at")
            .select("id")) as Array<{
            id: number | string;
        }>;
        if (live.length !== wanted.size)
            throw new PlatformError(422, "E_SUPPORT_OPERATOR", "Every member must be a live operator");
    }
    const current = (await trx
        .from("support_team_members")
        .where("team_id", teamId)
        .select("platform_user_id", "is_lead")) as Array<{
        platform_user_id: number | string;
        is_lead: boolean;
    }>;
    const now = new Map(current.map((m) => [Number(m.platform_user_id), m.is_lead]));
    const removed = [...now.keys()].filter((id) => !wanted.has(id));
    const upserts = [...wanted.entries()].filter(([id, lead]) => now.get(id) !== lead);
    if (removed.length === 0 && upserts.length === 0) return false;
    if (removed.length > 0)
        await trx.from("support_team_members").where("team_id", teamId).whereIn("platform_user_id", removed).delete();
    for (const [id, lead] of upserts) {
        await trx.rawQuery(
            `INSERT INTO support_team_members (team_id, platform_user_id, is_lead) VALUES (?, ?, ?)
             ON CONFLICT (team_id, platform_user_id) DO UPDATE SET is_lead = EXCLUDED.is_lead`,
            [teamId, id, lead],
        );
    }
    await PlatformAudit.record(
        ctx,
        { action: "support.team.members", entityKind: "support_team", entityId: teamId, payload: { members } },
        trx,
    );
    return true;
}

export async function createTeam(ctx: HttpContext, input: TeamInput & { key: string; name: { fa: string; en?: string } }) {
    const max = (await admin().from("support_teams").max("position as p").first()) as { p: number | null } | null;
    const row = await insertRow(ctx, TEAMS, {
        key: input.key,
        name: { fa: input.name.fa.trim(), en: (input.name.en ?? "").trim() || input.name.fa.trim() },
        active: input.active ?? true,
        position: input.position ?? Number(max?.p ?? 0) + 1,
    });
    if (input.members) await admin().transaction((trx) => syncMembers(ctx, trx, Number(row.id), input.members!));
    return teamById(Number(row.id));
}

export async function updateTeam(ctx: HttpContext, id: number, input: TeamInput) {
    const { changed } = await writeRow(ctx, TEAMS, id, {
        name: input.name ? { fa: input.name.fa.trim(), en: (input.name.en ?? "").trim() || input.name.fa.trim() } : undefined,
        active: input.active,
        position: input.position,
    });
    const membersChanged = input.members ? await admin().transaction((trx) => syncMembers(ctx, trx, id, input.members!)) : false;
    return { data: await teamById(id), changed: changed || membersChanged };
}

/** The fallback team «عمومی» cannot go; tickets of a deleted team fall back to it. */
export async function deleteTeam(ctx: HttpContext, id: number) {
    await deleteRow(ctx, TEAMS, id, async (row, trx) => {
        if (row.key === FALLBACK_TEAM_KEY)
            throw new PlatformError(409, "E_SUPPORT_TEAM_FALLBACK", "The fallback team can't be deleted");
        await trx.from("support_tickets").where("team_key", String(row.key)).update({ team_key: FALLBACK_TEAM_KEY });
    });
}

/* SLA matrix ---------------------------------------------------------------------------------- */

const SLA: CrudSpec = { table: "support_sla_policies", entity: "support_sla_policy", what: "sla_policy" };

export function slaPayload(row: Record<string, unknown>) {
    return {
        id: Number(row.id),
        plan_tier: String(row.plan_tier),
        priority: String(row.priority),
        first_response_min: Number(row.first_response_min),
        next_response_min: Number(row.next_response_min),
        resolution_min: Number(row.resolution_min),
        clock: String(row.clock),
    };
}

export async function listSlaPolicies() {
    const rows = (await admin()
        .from("support_sla_policies")
        .orderBy("plan_tier", "asc")
        .orderByRaw("CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END")
        .select("*")) as Array<Record<string, unknown>>;
    return rows.map(slaPayload);
}

export interface SlaInput {
    planTier?: string;
    priority?: string;
    firstResponseMin?: number;
    nextResponseMin?: number;
    resolutionMin?: number;
    clock?: string;
}

export async function createSlaPolicy(ctx: HttpContext, input: Required<SlaInput>) {
    const row = await insertRow(ctx, SLA, {
        plan_tier: input.planTier,
        priority: input.priority,
        first_response_min: input.firstResponseMin,
        next_response_min: input.nextResponseMin,
        resolution_min: input.resolutionMin,
        clock: input.clock,
    });
    return slaPayload(row);
}

/** New targets apply to tickets opened afterwards (existing dues are never backdated). */
export async function updateSlaPolicy(ctx: HttpContext, id: number, input: SlaInput) {
    const { row, changed } = await writeRow(ctx, SLA, id, {
        first_response_min: input.firstResponseMin,
        next_response_min: input.nextResponseMin,
        resolution_min: input.resolutionMin,
        clock: input.clock,
    });
    return { data: slaPayload(row), changed };
}

export async function deleteSlaPolicy(ctx: HttpContext, id: number) {
    await deleteRow(ctx, SLA, id);
}

/* Business calendar --------------------------------------------------------------------------- */

export function calendarPayload(calendar: BusinessCalendar) {
    return {
        timezone: calendar.timezone,
        utc_offset_minutes: calendar.utcOffsetMinutes,
        weekly: calendar.weekly,
        half_day_end: calendar.halfDayEnd,
    };
}

export async function getCalendar() {
    return calendarPayload(await loadCalendar(admin()));
}

/** Weekly hours and the half-day end. 422 `E_SUPPORT_CALENDAR` with the problems when the result is unusable. */
export async function updateCalendar(
    ctx: HttpContext,
    input: { weekly?: BusinessCalendar["weekly"]; halfDayEnd?: string },
): Promise<{ data: ReturnType<typeof calendarPayload>; changed: boolean }> {
    const current = await loadCalendar(admin());
    const next: BusinessCalendar = {
        ...current,
        weekly: input.weekly ? { ...current.weekly, ...input.weekly } : current.weekly,
        halfDayEnd: input.halfDayEnd ?? current.halfDayEnd,
    };
    for (const day of WEEKDAYS) next.weekly[day] ??= [];
    const problems = calendarProblems(next);
    if (problems.length > 0) throw new PlatformError(422, "E_SUPPORT_CALENDAR", "The calendar has problems", { problems });
    if (same(current.weekly, next.weekly) && current.halfDayEnd === next.halfDayEnd)
        return { data: calendarPayload(current), changed: false };
    await admin().rawQuery(
        `INSERT INTO support_business_calendar (id, weekly, half_day_end, updated_at) VALUES (1, ?::jsonb, ?, now())
         ON CONFLICT (id) DO UPDATE SET weekly = EXCLUDED.weekly, half_day_end = EXCLUDED.half_day_end, updated_at = now()`,
        [JSON.stringify(next.weekly), next.halfDayEnd],
    );
    await PlatformAudit.record(ctx, {
        action: "support.calendar.update",
        entityKind: "support_business_calendar",
        entityId: 1,
        payload: { weekly: next.weekly, half_day_end: next.halfDayEnd },
    });
    return { data: calendarPayload(next), changed: true };
}

/* Holidays ------------------------------------------------------------------------------------ */

const HOLIDAYS: CrudSpec = { table: "support_holidays", entity: "support_holiday", what: "holiday" };

export function holidayPayload(row: Record<string, unknown>) {
    const date = row.date instanceof Date ? row.date : new Date(String(row.date));
    const ymd =
        typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.date)
            ? row.date.slice(0, 10)
            : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return { id: Number(row.id), date: ymd, title: String(row.title), kind: String(row.kind), half_day: row.half_day === true };
}

export async function listHolidays(filter: { from?: string; to?: string }) {
    const query = admin()
        .from("support_holidays")
        .orderBy("date", "asc")
        .select("id", admin().raw("to_char(date, 'YYYY-MM-DD') as date"), "title", "kind", "half_day");
    if (filter.from) query.where("date", ">=", filter.from);
    if (filter.to) query.where("date", "<=", filter.to);
    return ((await query) as Array<Record<string, unknown>>).map(holidayPayload);
}

export interface HolidayInput {
    date?: string;
    title?: string;
    kind?: string;
    halfDay?: boolean;
}

async function holidayById(id: number) {
    const row = (await admin()
        .from("support_holidays")
        .where("id", id)
        .select("id", admin().raw("to_char(date, 'YYYY-MM-DD') as date"), "title", "kind", "half_day")
        .first()) as Record<string, unknown> | null;
    if (!row) throw notFound("holiday");
    return holidayPayload(row);
}

export async function createHoliday(ctx: HttpContext, input: Required<Pick<HolidayInput, "date" | "title">> & HolidayInput) {
    const row = await insertRow(ctx, HOLIDAYS, {
        date: input.date,
        title: input.title.trim(),
        kind: input.kind ?? "custom",
        half_day: input.halfDay ?? false,
    });
    return holidayById(Number(row.id));
}

/** A moon-sighting shift is a date change. */
export async function updateHoliday(ctx: HttpContext, id: number, input: HolidayInput) {
    const current = await holidayById(id);
    const patch: Record<string, unknown> = {};
    if (input.date !== undefined && input.date !== current.date) patch.date = input.date;
    if (input.title !== undefined && input.title.trim() !== current.title) patch.title = input.title.trim();
    if (input.kind !== undefined && input.kind !== current.kind) patch.kind = input.kind;
    if (input.halfDay !== undefined && input.halfDay !== current.half_day) patch.half_day = input.halfDay;
    if (Object.keys(patch).length === 0) return { data: current, changed: false };
    await admin().transaction(async (trx) => {
        try {
            await trx
                .from("support_holidays")
                .where("id", id)
                .update({ ...patch, updated_at: new Date() });
        } catch (error) {
            translateDbError(error, "holiday");
        }
        await PlatformAudit.record(
            ctx,
            { action: "support.holiday.update", entityKind: "support_holiday", entityId: id, payload: { to: patch } },
            trx,
        );
    });
    return { data: await holidayById(id), changed: true };
}

export async function deleteHoliday(ctx: HttpContext, id: number) {
    await deleteRow(ctx, HOLIDAYS, id);
}

/* Help snippets ------------------------------------------------------------------------------- */

const SNIPPETS: CrudSpec = { table: "support_help_snippets", entity: "support_help_snippet", what: "snippet" };

export function snippetPayload(row: Record<string, unknown>) {
    return {
        id: Number(row.id),
        key: row.key === null ? null : String(row.key),
        category_key: row.category_key === null ? null : String(row.category_key),
        title: String(row.title),
        body: String(row.body),
        keywords: (row.keywords as string[] | null) ?? [],
        route_prefix: row.route_prefix === null ? null : String(row.route_prefix),
        position: Number(row.position ?? 0),
        active: row.active === true,
    };
}

export async function listSnippets(filter: { category?: string }) {
    const query = admin()
        .from("support_help_snippets")
        .orderBy([
            { column: "position", order: "asc" },
            { column: "id", order: "asc" },
        ]);
    if (filter.category) query.where("category_key", filter.category);
    return ((await query.select("*")) as Array<Record<string, unknown>>).map(snippetPayload);
}

export interface SnippetInput {
    categoryKey?: string | null;
    title?: string;
    body?: string;
    keywords?: string[];
    routePrefix?: string | null;
    position?: number;
    active?: boolean;
}

function snippetValues(input: SnippetInput): Record<string, unknown> {
    return {
        category_key: input.categoryKey,
        title: input.title?.trim(),
        body: input.body,
        keywords: input.keywords?.map((k) => k.trim()).filter(Boolean),
        route_prefix: input.routePrefix,
        position: input.position,
        active: input.active,
    };
}

export async function createSnippet(ctx: HttpContext, input: SnippetInput & { title: string; body: string }) {
    const values = Object.fromEntries(Object.entries(snippetValues(input)).filter(([, v]) => v !== undefined));
    return snippetPayload(await insertRow(ctx, SNIPPETS, values));
}

export async function updateSnippet(ctx: HttpContext, id: number, input: SnippetInput) {
    const { row, changed } = await writeRow(ctx, SNIPPETS, id, snippetValues(input));
    return { data: snippetPayload(row), changed };
}

export async function deleteSnippet(ctx: HttpContext, id: number) {
    await deleteRow(ctx, SNIPPETS, id);
}

/* Operators ------------------------------------------------------------------------------------ */

/** Every live operator with their teams and «غایب» flag (assignee select, mentions). */
export async function listOperators() {
    const rows = (await admin()
        .from("platform_users as p")
        .leftJoin("platform_operator_availability as a", "a.platform_user_id", "p.id")
        .whereNull("p.deleted_at")
        .orderBy("p.name", "asc")
        .select("p.id", "p.name", "p.role", "p.avatar", "a.away", "a.away_since")) as Array<Record<string, unknown>>;
    const teams = (await admin()
        .from("support_team_members as m")
        .join("support_teams as t", "t.id", "m.team_id")
        .select("m.platform_user_id", "t.key", "m.is_lead")) as Array<{
        platform_user_id: number | string;
        key: string;
        is_lead: boolean;
    }>;
    return rows.map((row) => ({
        id: Number(row.id),
        name: String(row.name),
        role: String(row.role),
        avatar_url: avatarUrls(row.avatar)?.small ?? null,
        away: row.away === true,
        away_since: iso(row.away_since),
        teams: teams
            .filter((t) => Number(t.platform_user_id) === Number(row.id))
            .map((t) => ({ key: t.key, is_lead: t.is_lead === true })),
    }));
}
