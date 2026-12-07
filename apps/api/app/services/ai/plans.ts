import router from "@adonisjs/core/services/router";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { can } from "#authz/capabilities";
import { isMcpNever, MCP_ROUTE_POLICY } from "#authz/mcp_policy";
import type { MemberRole } from "#authz/roles";
import { AiErrors } from "#exceptions/ai_error";
import { requestBodyForHash } from "#middleware/mcp_policy_middleware";
import McpPlanModel from "#models/mcp_plan";
import {
    type BudgetChangeSet,
    type BudgetSubject,
    budgetError,
    budgetSubjectOf,
    dryRunBudgets,
} from "#services/ai/budget_service";
import type { BudgetVerdict } from "#services/ai/budget_service";
import {
    canonicalExportFields,
    canonicalExportQuery,
    countExport,
    customerExportInputValidator,
    type ExportRow,
    exportPage,
    exportQueryHash,
} from "#services/ai/export";
import type { McpRequestContext } from "#services/ai/grant_types";
import { operationRequestHash } from "#services/ai/plan_hash";
import { isWritePlanKind, type OperationRender, PLAN_KIND_SPECS, type WritePlanKind } from "#services/ai/plan_kinds";
import {
    type CustomerExportQuery,
    type ExportField,
    type McpPlan,
    type McpPlanOperation,
    OPEN_PLAN_STATUSES,
    PLAN_DEADLINE_SECONDS,
    PLAN_KINDS,
    PLAN_LIMITS,
    type PlanResult,
    type PlanStatus,
    type RenderedBudget,
    type RenderedPlan,
} from "#services/ai/plan_types";
import { budgetLimitsFor } from "#services/ai/policy_defaults";
import { adminShopUrl } from "#services/platform/admin_url";

/**
 * Plans (`docs/mcp.md` §4.6, the single binding plan contract; §7.2). `apps/mcp` proposes
 * operations; this service validates them against the kind's declared change set and the route's
 * own validators, checks the route policy for the grant, hashes each operation, renders the diff
 * from the database, decides the tier from a budget dry run, and later claims, completes and pages
 * customer exports. Every function runs on the request transaction.
 */

/** `POST /mcp/plans` body before the kind-specific checks. */
export const createPlanValidator = vine.compile(
    vine.object({
        kind: vine.enum(PLAN_KINDS),
        tool: vine
            .string()
            .trim()
            .minLength(1)
            .maxLength(64)
            .regex(/^[a-z][a-z0-9_]*$/),
        ai_note: vine.string().trim().maxLength(PLAN_LIMITS.aiNoteChars).optional(),
        operations: vine
            .array(
                vine.object({
                    route: vine.string().trim().minLength(1).maxLength(96),
                    method: vine.enum(["POST", "PUT", "PATCH", "DELETE"] as const),
                    path: vine.string().trim().startsWith("/api/v1/admin/").maxLength(2048),
                    body: vine.any().optional(),
                }),
            )
            .minLength(1)
            .maxLength(PLAN_LIMITS.operationsPerPlan)
            .optional(),
        query: vine.any().optional(),
        fields: vine.any().optional(),
    }),
);

type PlanInput = Awaited<ReturnType<typeof createPlanValidator.validate>>;
type OperationIn = NonNullable<PlanInput["operations"]>[number];

/** The shop a wire plan links into. */
export interface PlanShop {
    slug: string;
}

/** One stored operation as the service reads it. */
export interface StoredOperation {
    idx: number;
    route: string;
    method: string;
    path: string;
    body: unknown;
    item_count: number;
    consumed_at: Date | null;
    response_status: number | null;
    error_code: string | null;
}

function secondsFromNow(seconds: number): DateTime {
    return DateTime.utc().plus({ seconds });
}

/**
 * The route a concrete path reaches, with its params; refuses one that is not `route`. A query
 * string is refused outright: no plan kind declares one, and it would reach the controller unchecked
 * (`?force=1` turns a rendered trash into a permanent delete) while still matching `req_sha256`.
 */
function matchRoute(operation: OperationIn, field: string): Record<string, string> {
    if (/[?#]/.test(operation.path)) throw AiErrors.fieldForbidden(`${field}.path`, "query_string");
    const path = operation.path;
    const matched = router.match(path, operation.method, true);
    if (!matched || matched.route.name !== operation.route) throw AiErrors.fieldForbidden(`${field}.path`, "route_mismatch");
    return Object.fromEntries(Object.entries(matched.params ?? {}).map(([key, value]) => [key, String(value)]));
}

/** Step 2: the route policy for this grant (allowlist, never-list, params, access, role). */
function assertRouteForGrant(mcp: McpRequestContext, route: string, params: Record<string, string>, capability: string): void {
    const policy = MCP_ROUTE_POLICY[route];
    if (!policy) throw AiErrors.routeForbidden();
    if (isMcpNever(capability as never)) throw AiErrors.routeForbidden();
    if (!can(mcp.grant.role, capability as never)) throw AiErrors.routeForbidden();
    if (policy.access === "write" && mcp.effectiveAccess !== "read_write") throw AiErrors.readOnly();
    for (const [param, allowed] of Object.entries(policy.params ?? {})) {
        if (!allowed.includes(params[param] ?? "")) throw AiErrors.routeForbidden();
    }
}

function rendered(verdicts: readonly BudgetVerdict[], renders: readonly OperationRender[]): RenderedPlan {
    const items = renders.flatMap((render) => render.items);
    const prices = renders.flatMap((render) => render.prices);
    let rialDelta = 0;
    for (const price of prices) {
        if (price.before !== null && price.after !== null) rialDelta += price.after - price.before;
    }
    const affected: Record<string, number> = {};
    for (const render of renders) {
        for (const [key, value] of Object.entries(render.affected ?? {})) affected[key] = (affected[key] ?? 0) + value;
    }
    const budgets: RenderedBudget[] = verdicts.map((v) => ({ ...v, over: true }));
    return {
        count: items.length,
        items,
        rial_delta: rialDelta,
        skipped: renders.flatMap((render) => render.skipped),
        budgets,
        ...(Object.keys(affected).length > 0 ? { affected } : {}),
    };
}

/** The change set the budgets see for a write kind's renders. */
function changeSetOf(kind: WritePlanKind, renders: readonly OperationRender[], itemCounts: readonly number[]): BudgetChangeSet {
    const bulk = PLAN_KIND_SPECS[kind].bulk;
    return {
        writes: itemCounts.length,
        bulkItems: bulk ? itemCounts.reduce((sum, count) => sum + count, 0) : undefined,
        trash: renders.reduce((sum, render) => sum + render.trash, 0),
        prices: renders.flatMap((render) => render.prices),
        discounts: renders.flatMap((render) => render.discounts ?? []),
    };
}

/** Plan-creation subject: the member's limits, never lifted by an approval. */
function dryRunSubject(mcp: McpRequestContext): BudgetSubject {
    return { ...budgetSubjectOf(mcp), approvedMetrics: [], viaPlan: true };
}

/** Renders stored (or proposed) operations of a write kind from the current database state. */
export async function renderOperations(
    trx: TransactionClientContract,
    kind: WritePlanKind,
    operations: ReadonlyArray<{ route: string; method: string; path: string; body: unknown }>,
): Promise<OperationRender[]> {
    const spec = PLAN_KIND_SPECS[kind];
    const out: OperationRender[] = [];
    for (const operation of operations) {
        const route = spec.routes[operation.route];
        const matched = router.match(operation.path.split("?")[0]!, operation.method, true);
        if (!route || !matched) {
            out.push({ items: [], skipped: [], prices: [], trash: 0 });
            continue;
        }
        const params = Object.fromEntries(Object.entries(matched.params ?? {}).map(([key, value]) => [key, String(value)]));
        out.push(await route.render(trx, operation.body, params));
    }
    return out;
}

/** Plans of this grant counting against the open-plan cap (deadlines checked inline). */
async function openPlanCount(trx: TransactionClientContract, mcp: McpRequestContext): Promise<number> {
    const row = (await trx
        .from("mcp_plans")
        .where("tenant_id", mcp.grant.tenantId)
        .where("grant_id", mcp.grant.id)
        .whereIn("status", [...OPEN_PLAN_STATUSES])
        .where((q) =>
            q
                .where((open) => open.whereNot("status", "applying").where("expires_at", ">", new Date()))
                .orWhere((applying) => applying.where("status", "applying").where("applying_expires_at", ">", new Date())),
        )
        .count("* as count")
        .first()) as { count: string | number } | null;
    return Number(row?.count ?? 0);
}

interface NewPlan {
    kind: (typeof PLAN_KINDS)[number];
    tool: string;
    tier: 2 | 3;
    approvalReason: "customer_export" | "over_budget" | null;
    rendered: RenderedPlan;
    aiNote: string | null;
    export?: { query: CustomerExportQuery; fields: ExportField[]; count: number };
    operations: Array<{ route: string; method: string; path: string; body: unknown; itemCount: number }>;
}

async function insertPlan(trx: TransactionClientContract, mcp: McpRequestContext, plan: NewPlan, publicId: string) {
    const status: PlanStatus = plan.tier === 3 ? "awaiting_approval" : "previewed";
    const deadline = plan.tier === 3 ? PLAN_DEADLINE_SECONDS.awaiting_approval : PLAN_DEADLINE_SECONDS.previewed;
    const [row] = (await trx
        .table("mcp_plans")
        .insert({
            public_id: publicId,
            tenant_id: mcp.grant.tenantId,
            grant_id: mcp.grant.id,
            account_id: mcp.grant.accountId,
            user_id: mcp.grant.userId,
            tool: plan.tool,
            kind: plan.kind,
            tier: plan.tier,
            approval_reason: plan.approvalReason,
            status,
            rendered: JSON.stringify(plan.rendered),
            ai_note: plan.aiNote,
            export_query: plan.export ? JSON.stringify(plan.export.query) : null,
            export_query_sha256: plan.export ? exportQueryHash(plan.export.query) : null,
            export_fields: plan.export ? JSON.stringify(plan.export.fields) : null,
            export_count: plan.export ? plan.export.count : null,
            expires_at: secondsFromNow(deadline).toJSDate(),
        })
        .returning("id")) as Array<{ id: number | string }>;
    const planId = Number(row!.id);
    for (const [idx, operation] of plan.operations.entries()) {
        const body = requestBodyForHash(operation.body);
        await trx.table("mcp_plan_operations").insert({
            tenant_id: mcp.grant.tenantId,
            plan_id: planId,
            idx,
            route: operation.route,
            method: operation.method,
            path: operation.path,
            body: body === null ? null : JSON.stringify(body),
            req_sha256: operationRequestHash(operation.method, operation.path, body),
            item_count: operation.itemCount,
        });
    }
    return planId;
}

/** Validates, renders and tiers a write kind (§4.6 steps 1–5). */
async function prepareWritePlan(trx: TransactionClientContract, mcp: McpRequestContext, input: PlanInput): Promise<NewPlan> {
    const kind = input.kind as WritePlanKind;
    const spec = PLAN_KIND_SPECS[kind];
    if (mcp.effectiveAccess !== "read_write") throw AiErrors.readOnly();
    const operations = input.operations ?? [];
    if (operations.length === 0) throw AiErrors.fieldForbidden("operations", "empty");
    if (operations.length > spec.maxOperations) throw AiErrors.fieldForbidden("operations", "too_many");
    if (input.query !== undefined || input.fields !== undefined) throw AiErrors.fieldForbidden("query");
    const checked: NewPlan["operations"] = [];
    for (const [index, operation] of operations.entries()) {
        const field = `operations.${index}`;
        const route = spec.routes[operation.route];
        if (!route || route.method !== operation.method) throw AiErrors.routeForbidden();
        const params = matchRoute(operation, field);
        assertRouteForGrant(mcp, operation.route, params, route.capability);
        const itemCount = await route.check(operation.body ?? null, `${field}.body`);
        checked.push({ ...operation, body: operation.body ?? null, itemCount });
    }
    const renders = await renderOperations(trx, kind, checked);
    const verdicts = await dryRunBudgets(
        trx,
        dryRunSubject(mcp),
        changeSetOf(
            kind,
            renders,
            checked.map((operation) => operation.itemCount),
        ),
    );
    const hard = verdicts.find((v) => !v.approvable);
    if (hard) throw budgetError(hard);
    if (kind === "over_budget" && verdicts.length === 0) throw AiErrors.planNotNeeded();
    const over = verdicts.length > 0;
    return {
        kind,
        tool: input.tool,
        tier: over ? 3 : 2,
        approvalReason: over ? "over_budget" : null,
        rendered: rendered(verdicts, renders),
        aiNote: input.ai_note ?? null,
        operations: checked,
    };
}

/** A customer export: canonical filter, approved fields, the count and the hard cap (§4.6, §5.5). */
async function prepareExportPlan(trx: TransactionClientContract, mcp: McpRequestContext, input: PlanInput): Promise<NewPlan> {
    if (input.operations !== undefined) throw AiErrors.fieldForbidden("operations");
    if (isMcpNever("customers.manage") || !can(mcp.grant.role, "customers.manage")) throw AiErrors.routeForbidden();
    const parsed = await customerExportInputValidator.validate({ query: input.query ?? {}, fields: input.fields });
    const query = canonicalExportQuery(parsed.query as CustomerExportQuery);
    const fields = canonicalExportFields(parsed.fields as ExportField[]);
    const count = await countExport(trx, query);
    const verdicts = await dryRunBudgets(trx, dryRunSubject(mcp), { customerRows: count });
    const hard = verdicts.find((v) => !v.approvable);
    if (hard) throw budgetError(hard);
    return {
        kind: "customer_export",
        tool: input.tool,
        tier: 3,
        approvalReason: "customer_export",
        rendered: { count, items: [], rial_delta: 0, skipped: [], budgets: [], export: { query, fields, count } },
        aiNote: input.ai_note ?? null,
        export: { query, fields, count },
        operations: [],
    };
}

/** Refuses a body larger than the plan cap (the parsed body re-serialised). */
export function assertPlanBodySize(body: unknown): void {
    if (Buffer.byteLength(JSON.stringify(body ?? null), "utf8") > PLAN_LIMITS.bodyBytes) {
        throw AiErrors.fieldForbidden("operations", "too_large");
    }
}

/**
 * `POST /mcp/plans` (§4.6 "What the API does"). Answers the new plan row id and public id; tier 3
 * plans are announced by the caller (bell + audit).
 */
export async function createPlan(
    trx: TransactionClientContract,
    mcp: McpRequestContext,
    input: PlanInput,
    publicId: string,
): Promise<{ id: number; tier: 2 | 3; kind: string }> {
    await trx.from("oauth_grants").where("tenant_id", mcp.grant.tenantId).where("id", mcp.grant.id).forUpdate().first();
    if ((await openPlanCount(trx, mcp)) >= PLAN_LIMITS.openPerGrant) throw AiErrors.planLimit();
    const plan = isWritePlanKind(input.kind) ? await prepareWritePlan(trx, mcp, input) : await prepareExportPlan(trx, mcp, input);
    const id = await insertPlan(trx, mcp, plan, publicId);
    return { id, tier: plan.tier, kind: plan.kind };
}

/** The stored operations of a plan, by index. */
export async function planOperations(trx: TransactionClientContract, planId: number): Promise<StoredOperation[]> {
    const rows = (await trx
        .from("mcp_plan_operations")
        .where("plan_id", planId)
        .orderBy("idx", "asc")
        .select(
            "idx",
            "route",
            "method",
            "path",
            "body",
            "item_count",
            "consumed_at",
            "response_status",
            "error_code",
        )) as StoredOperation[];
    return rows.map((row) => ({ ...row, idx: Number(row.idx), item_count: Number(row.item_count) }));
}

/** A plan of this grant (404 otherwise: another grant's plan does not exist for this caller). */
export async function grantPlan(
    trx: TransactionClientContract,
    mcp: McpRequestContext,
    publicId: string,
    lock = false,
): Promise<McpPlanModel | null> {
    const query = McpPlanModel.query({ client: trx })
        .where("public_id", publicId)
        .where("tenant_id", mcp.grant.tenantId)
        .where("grant_id", mcp.grant.id);
    if (lock) query.forUpdate();
    return query.first();
}

/** The deadline of the plan's current status. */
function deadlineOf(plan: McpPlanModel): DateTime | null {
    if (plan.status === "applying") return plan.applyingExpiresAt;
    if ((OPEN_PLAN_STATUSES as readonly string[]).includes(plan.status)) return plan.expiresAt;
    return null;
}

/** Whether the plan's status deadline has passed. */
export function isPastDeadline(plan: McpPlanModel): boolean {
    const deadline = deadlineOf(plan);
    return deadline !== null && deadline.toMillis() <= Date.now();
}

/**
 * Applies a passed deadline inline (the sweep does the same hourly): an open plan becomes
 * `expired`, an `applying` one `failed`. Answers whether it changed.
 */
export async function settleDeadline(trx: TransactionClientContract, plan: McpPlanModel): Promise<boolean> {
    if (!isPastDeadline(plan)) return false;
    plan.status = plan.status === "applying" ? "failed" : "expired";
    await trx.from("mcp_plans").where("id", Number(plan.id)).update({ status: plan.status, updated_at: new Date() });
    return true;
}

/** The export target: the count approved, capped by the member's hard row limit. */
export function exportTarget(plan: McpPlanModel, role: MemberRole, budgets: McpRequestContext["policy"]["budgets"]): number {
    return Math.min(plan.exportCount ?? 0, budgetLimitsFor(role, budgets).customer_export_max_rows);
}

/** The `McpPlan` wire shape (§4.6). */
export function planObject(
    plan: McpPlanModel,
    operations: readonly StoredOperation[],
    shop: PlanShop,
    options: { requests?: boolean } = {},
): McpPlan {
    const exportFields = (plan.exportFields ?? null) as ExportField[] | null;
    return {
        id: plan.publicId,
        kind: plan.kind as McpPlan["kind"],
        tool: plan.tool,
        tier: plan.tier === 3 ? 3 : 2,
        status: plan.status as PlanStatus,
        approval_reason: (plan.approvalReason ?? null) as McpPlan["approval_reason"],
        rendered: plan.rendered as RenderedPlan,
        operations: operations.map((operation) => ({
            idx: operation.idx,
            route: operation.route,
            item_count: operation.item_count,
            ...(options.requests === true ? operationRequest(operation) : {}),
        })),
        ...(plan.kind === "customer_export"
            ? { export: { fields: exportFields ?? [], count: plan.exportCount ?? 0, served: plan.rowsServed } }
            : {}),
        expires_at: plan.expiresAt.toUTC().toISO()!,
        approval_url: plan.tier === 3 ? adminShopUrl(shop.slug, `/ai/approvals/${plan.publicId}`) : null,
        created_at: plan.createdAt.toUTC().toISO()!,
        decided_at: plan.decidedAt?.toUTC().toISO() ?? null,
        applied_at: plan.appliedAt?.toUTC().toISO() ?? null,
        result: (plan.result ?? null) as PlanResult | null,
    };
}

/** The stored request of an operation, for the grant that replays it (`plan_apply`). */
function operationRequest(operation: StoredOperation): Required<Pick<McpPlanOperation, "method" | "path" | "body" | "consumed">> {
    const body = typeof operation.body === "string" ? (JSON.parse(operation.body) as unknown) : operation.body;
    return {
        method: operation.method,
        path: operation.path,
        body: body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null,
        consumed: operation.consumed_at !== null,
    };
}

/** `POST /mcp/plans/:id/claim`: `previewed | approved → applying` (§4.6). */
export async function claimPlan(trx: TransactionClientContract, mcp: McpRequestContext, plan: McpPlanModel): Promise<void> {
    if (isPastDeadline(plan)) throw AiErrors.planExpired();
    if (plan.status !== "previewed" && plan.status !== "approved") throw AiErrors.planState(plan.status);
    if (plan.kind !== "customer_export" && mcp.effectiveAccess !== "read_write") throw AiErrors.readOnly();
    const seconds = plan.kind === "customer_export" ? PLAN_DEADLINE_SECONDS.applyingExport : PLAN_DEADLINE_SECONDS.applying;
    const applyingExpiresAt = secondsFromNow(seconds);
    const updated = await trx
        .from("mcp_plans")
        .where("id", Number(plan.id))
        .whereIn("status", ["previewed", "approved"])
        .update({ status: "applying", applying_expires_at: applyingExpiresAt.toJSDate(), updated_at: new Date() }, ["id"]);
    if (updated.length === 0) throw AiErrors.planState(plan.status);
    plan.status = "applying";
    plan.applyingExpiresAt = applyingExpiresAt;
}

/**
 * The outcome of an applying plan from its operation rows (§4.6 `complete`): an operation counts as
 * applied once consumed with a 2xx answer; one never consumed (or rolled back with its request) did
 * not apply. A customer export is applied once it served its target.
 */
export function deriveResult(
    plan: McpPlanModel,
    operations: readonly StoredOperation[],
    exportTargetRows: number,
): { status: PlanStatus; result: PlanResult } {
    if (plan.kind === "customer_export") {
        const served = plan.rowsServed;
        const status: PlanStatus = served >= exportTargetRows ? "applied" : served > 0 ? "partially_applied" : "failed";
        return { status, result: { applied: served, skipped: [], failed: [] } };
    }
    let applied = 0;
    let appliedOps = 0;
    const failed: PlanResult["failed"] = [];
    for (const operation of operations) {
        const ok =
            operation.consumed_at !== null &&
            operation.response_status !== null &&
            operation.response_status >= 200 &&
            operation.response_status < 300;
        if (ok) {
            applied += operation.item_count;
            appliedOps += 1;
        } else {
            failed.push({ idx: operation.idx, error: operation.error_code ?? "not_applied" });
        }
    }
    const status = derivedStatus(appliedOps, operations.length);
    const skipped = ((plan.rendered as RenderedPlan | null)?.skipped ?? []).map((item) => ({
        id: item.entity_id,
        reason: item.reason,
    }));
    return { status, result: { applied, skipped, failed } };
}

function derivedStatus(appliedOps: number, total: number): PlanStatus {
    if (total > 0 && appliedOps === total) return "applied";
    if (appliedOps > 0) return "partially_applied";
    return "failed";
}

/** `POST /mcp/plans/:id/complete`. */
export async function completePlan(
    trx: TransactionClientContract,
    mcp: McpRequestContext,
    plan: McpPlanModel,
    operations: readonly StoredOperation[],
): Promise<void> {
    if (plan.status !== "applying") throw AiErrors.planState(plan.status);
    const { status, result } = deriveResult(plan, operations, exportTarget(plan, mcp.grant.role, mcp.policy.budgets));
    const now = DateTime.utc();
    await trx
        .from("mcp_plans")
        .where("id", Number(plan.id))
        .update({ status, result: JSON.stringify(result), applied_at: now.toJSDate(), updated_at: now.toJSDate() });
    plan.status = status;
    plan.result = result;
    plan.appliedAt = now;
}

/** `POST /mcp/plans/:id/export/next` (§5.5): one server-side page of an approved export. */
export async function nextExportPage(
    trx: TransactionClientContract,
    mcp: McpRequestContext,
    plan: McpPlanModel,
): Promise<{ rows: ExportRow[]; served: number; remaining: number; done: boolean }> {
    if (plan.kind !== "customer_export") throw AiErrors.planState(plan.status);
    if (plan.status !== "applying") throw AiErrors.planState(plan.status);
    if (isPastDeadline(plan)) throw AiErrors.planExpired();
    const target = exportTarget(plan, mcp.grant.role, mcp.policy.budgets);
    if (plan.rowsServed >= target) throw AiErrors.planState(plan.status, { done: true });
    const limit = Math.min(PLAN_LIMITS.exportPageRows, target - plan.rowsServed);
    const rows = await exportPage(
        trx,
        plan.exportQuery as CustomerExportQuery,
        (plan.exportFields ?? []) as ExportField[],
        Number(plan.exportCursor ?? 0),
        limit,
    );
    const served = plan.rowsServed + rows.length;
    const exhausted = rows.length < limit;
    const cursor = rows.length > 0 ? rows.at(-1)!.id : Number(plan.exportCursor ?? 0);
    await trx
        .from("mcp_plans")
        .where("id", Number(plan.id))
        .update({ rows_served: served, export_cursor: cursor, updated_at: new Date() });
    plan.rowsServed = served;
    const remaining = exhausted ? 0 : Math.max(0, target - served);
    return { rows, served, remaining, done: remaining === 0 };
}

/**
 * The approval page's `rendered` (§7.3 point 2), rebuilt from the stored operations and the current
 * database state, with the budgets dry-run again for the requester. Exports re-count the filter.
 */
export async function rebuildRendered(
    trx: TransactionClientContract,
    plan: McpPlanModel,
    operations: readonly StoredOperation[],
    subject: BudgetSubject,
): Promise<RenderedPlan> {
    if (plan.kind === "customer_export") {
        const query = plan.exportQuery as CustomerExportQuery;
        const fields = (plan.exportFields ?? []) as ExportField[];
        const count = await countExport(trx, query);
        const verdicts = await dryRunBudgets(trx, subject, { customerRows: count });
        return {
            count,
            items: [],
            rial_delta: 0,
            skipped: [],
            budgets: verdicts.map((v) => ({ ...v, over: true })),
            export: { query, fields, count },
        };
    }
    if (!isWritePlanKind(plan.kind)) return plan.rendered as RenderedPlan;
    const renders = await renderOperations(trx, plan.kind, operations);
    const verdicts = await dryRunBudgets(
        trx,
        subject,
        changeSetOf(
            plan.kind,
            renders,
            operations.map((operation) => operation.item_count),
        ),
    );
    return rendered(verdicts, renders);
}
