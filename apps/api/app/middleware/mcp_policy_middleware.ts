import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";
import { errors as limiterErrors } from "@adonisjs/limiter";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";

import { MCP_ROUTE_POLICY, type McpPii, type McpRoutePolicy } from "#authz/mcp_policy";
import { AiError, AiErrors } from "#exceptions/ai_error";
import { TABLE_VIEW_DEFAULT_LIMIT } from "#lib/table_view/constants";
import { MCP_HEADERS } from "#services/ai/assertion";
import {
    addToCounter,
    BudgetService,
    budgetError,
    budgetSubjectOf,
    lockCounter,
    notifyBudgetHit,
} from "#services/ai/budget_service";
import type { McpRequestContext } from "#services/ai/grant_types";
import { recordPiiRows } from "#services/ai/mcp_metrics";
import { runAsMcpRequest } from "#services/ai/mcp_request_store";
import { operationRequestHash } from "#services/ai/plan_hash";
import { type AiBudgetMetric, budgetLimitsFor } from "#services/ai/policy_defaults";
import { queueRequestLog, type RequestLogRow, writeRequestLogInTrx } from "#services/ai/request_log";
import { recordRateLimitThrottled } from "#services/metrics/domain_metrics";
import { currentTrx } from "#services/tenant_context";
import { mcpGrantBuckets } from "#start/limiter";

/**
 * `enforceMcpPolicy` (`docs/mcp.md` §4.9.4): run once per grant request by the member gate, around
 * the rest of the chain. In order:
 *
 *  1. the route allowlist (`MCP_ROUTE_POLICY`), else 403 `E_MCP_ROUTE_FORBIDDEN`;
 *  2. the param allowlists, else 403 `E_MCP_ROUTE_FORBIDDEN`; filters on a route's `unfilterable`
 *     identity columns, else 403 `E_MCP_FIELD_FORBIDDEN`;
 *  3. access: a `write` route needs an effective `read_write` grant, else 403 `E_MCP_READ_ONLY`;
 *  4. plan operations: with `X-Raayti-Mcp-Plan` the named operation of this grant's `applying` plan
 *     must match the route and the request hash and is consumed once on the request transaction;
 *     without it, `tier: 2` and `planAbove` routes answer 409 `E_MCP_PLAN_REQUIRED`;
 *  5. the per-grant and per-shop limiters (never the IP), then the AI budgets the policy owns
 *     (`#services/ai/budget_service`): `writes_per_day` per write request, `bulk_items_per_day` per
 *     consumed plan operation (its `item_count`);
 *  6. PII: `count` clamps a list's `limit` to the rows left today (none left → 409
 *     `E_AI_BUDGET_EXCEEDED`), then counts the identity rows served, raises `customer_rows_per_day`
 *     and writes the request-log row on the request transaction; `export` counts and logs the same
 *     way without the daily counter (an approved export page); `mask` strips identity fields from
 *     every row of the answer;
 *  7. idempotency for `write` routes with an `Idempotency-Key`: replay a stored 2xx answer (looked up
 *     before step 4, so a retried plan operation replays rather than answering `E_MCP_PLAN_OP_USED`),
 *     refuse a different body (409 `E_IDEMPOTENCY_MISMATCH`) or an in-flight duplicate (409
 *     `E_IDEMPOTENCY_IN_FLIGHT`), else store the answer before commit;
 *  8. `fresh` is stripped from the query (reports are never recomputed for a grant).
 *
 * Every request that gets here is logged (`#services/ai/request_log`). The rest of the chain runs
 * inside `runAsMcpRequest` (`#services/ai/mcp_request_store`) so `recordAudit` stamps rows even where a controller
 * passes no `ctx`.
 */

/** The longest `Idempotency-Key` accepted (`admin_idempotency_keys.key`). */
export const IDEMPOTENCY_KEY_MAX = 160;

/** The body a request hash covers: an empty body hashes as `null` (plan operations store it so too). */
export function requestBodyForHash(body: unknown): unknown {
    if (body === null || body === undefined) return null;
    if (typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 0) return null;
    return body;
}

/**
 * `sha256(method + " " + path?canonical query + "\n" + canonicalJSON(body))` of this request (§4.6 step
 * 3). The query is the one the client sent (`url(true)`), so it binds plan operations and idempotency
 * keys alike.
 */
export function requestHash(ctx: HttpContext): string {
    return operationRequestHash(ctx.request.method(), ctx.request.url(true), requestBodyForHash(ctx.request.body()));
}

/** Items in a batch-shaped body (`create` / `update` / `delete` / `items` arrays, or a bare array); at least 1. */
export function bodyItemCount(body: unknown): number {
    if (Array.isArray(body)) return Math.max(1, body.length);
    if (body === null || typeof body !== "object") return 1;
    const record = body as Record<string, unknown>;
    let count = 0;
    for (const key of ["create", "update", "delete", "items"]) {
        const value = record[key];
        if (Array.isArray(value)) count += value.length;
    }
    return Math.max(1, count);
}

/** State gathered for the request-log row. */
interface LogState {
    piiRows: number;
    piiIds: number[] | null;
    planOp: number | null;
    /** The row went into the request transaction already (the PII path). */
    written: boolean;
}

function routePolicy(ctx: HttpContext): { name: string; policy: McpRoutePolicy } {
    const name = ctx.route?.name;
    const policy = name ? MCP_ROUTE_POLICY[name] : undefined;
    if (!name || !policy) throw AiErrors.routeForbidden();
    return { name, policy };
}

function assertParams(ctx: HttpContext, policy: McpRoutePolicy): void {
    if (!policy.params) return;
    const params = ctx.request.params() as Record<string, unknown>;
    for (const [param, allowed] of Object.entries(policy.params)) {
        const value = params[param];
        if (typeof value !== "string" || !allowed.includes(value)) throw AiErrors.routeForbidden();
    }
}

/** The field of every `filter[]` / `filterOr[]` entry of the query (`field:op:value`). */
function filterFields(ctx: HttpContext): string[] {
    const qs = ctx.request.qs() as Record<string, unknown>;
    const fields: string[] = [];
    for (const key of ["filter", "filterOr"]) {
        const value = qs[key];
        const entries = Array.isArray(value)
            ? value
            : value !== null && typeof value === "object"
              ? Object.values(value)
              : [value];
        for (const entry of entries) if (typeof entry === "string") fields.push(entry.split(":")[0]!.trim());
    }
    return fields;
}

/** A route refuses filters on its `unfilterable` identity columns (403 `E_MCP_FIELD_FORBIDDEN`). */
function assertFilters(ctx: HttpContext, policy: McpRoutePolicy): void {
    const refused = policy.unfilterable;
    if (!refused?.length) return;
    for (const field of filterFields(ctx)) {
        if (refused.includes(field)) throw AiErrors.fieldForbidden(field, "masked");
    }
}

function stripFresh(ctx: HttpContext): void {
    const qs = ctx.request.qs() as Record<string, unknown>;
    if (!Object.hasOwn(qs, "fresh")) return;
    const { fresh: _fresh, ...rest } = qs;
    ctx.request.updateQs(rest);
}

/** Step 4: consumes the named plan operation, or refuses a route that needs one. */
async function consumePlanOperation(
    ctx: HttpContext,
    mcp: McpRequestContext,
    routeName: string,
    policy: McpRoutePolicy,
    trx: TransactionClientContract,
    state: LogState,
): Promise<void> {
    if (mcp.plan === null) {
        if (policy.tier === 2) throw AiErrors.planRequired();
        if (policy.planAbove !== undefined && bodyItemCount(ctx.request.body()) > policy.planAbove) throw AiErrors.planRequired();
        return;
    }
    if (mcp.plan.op < 0) throw AiErrors.planMismatch();
    const tenantId = String(mcp.grant.tenantId);
    /**
     * `FOR SHARE` until the request commits: `complete` locks the plan `FOR UPDATE`, so it waits for
     * every operation in flight and sees its write, and an operation arriving after `complete` reads
     * the settled status and is refused. Operations of one plan do not block each other.
     */
    const plan = (await trx
        .from("mcp_plans")
        .where("public_id", mcp.plan.publicId)
        .where("tenant_id", tenantId)
        .where("grant_id", String(mcp.grant.id))
        .select("id", "status", "applying_expires_at", "tier", "approval_reason", "rendered")
        .forShare()
        .first()) as {
        id: number | string;
        status: string;
        applying_expires_at: Date | null;
        tier: number;
        approval_reason: string | null;
        rendered: { budgets?: Array<{ metric: AiBudgetMetric; approvable: boolean }> } | null;
    } | null;
    if (!plan) throw AiErrors.planMismatch();
    if (plan.status !== "applying") throw AiErrors.planState(plan.status);
    if (!plan.applying_expires_at || new Date(plan.applying_expires_at).getTime() <= Date.now()) throw AiErrors.planExpired();
    const operation = (await trx
        .from("mcp_plan_operations")
        .where("plan_id", String(plan.id))
        .where("tenant_id", tenantId)
        .where("idx", mcp.plan.op)
        .select("id", "route", "req_sha256", "item_count")
        .first()) as { id: number | string; route: string; req_sha256: string; item_count: number } | null;
    if (!operation || operation.route !== routeName || operation.req_sha256 !== requestHash(ctx)) throw AiErrors.planMismatch();
    const consumed = await trx
        .from("mcp_plan_operations")
        .where("id", String(operation.id))
        .where("tenant_id", tenantId)
        .whereNull("consumed_at")
        .update({ consumed_at: new Date() }, ["id"]);
    if (consumed.length === 0) throw AiErrors.planOpUsed();
    mcp.planRowId = Number(plan.id);
    mcp.planTier = plan.tier === 3 ? 3 : 2;
    mcp.planApprovalReason = plan.approval_reason;
    mcp.planApprovedMetrics = (plan.rendered?.budgets ?? []).filter((b) => b.approvable).map((b) => b.metric);
    state.planOp = mcp.plan.op;
    await BudgetService.consumeBulkItems(mcp, Math.max(1, Number(operation.item_count)));
}

/** Step 5: the per-grant and per-shop budgets; a refusal is the limiter's own 429 with `Retry-After`. */
async function consumeLimiters(mcp: McpRequestContext, policy: McpRoutePolicy): Promise<void> {
    const buckets = mcpGrantBuckets();
    const spend: Array<[keyof typeof buckets, string]> = [
        ["shop", `mcp_shop:tenant:${mcp.grant.tenantId}`],
        ["grant", `mcp_grant:grant:${mcp.grant.id}`],
    ];
    if (policy.access === "write") spend.push(["grantWrites", `mcp_grant_writes:grant:${mcp.grant.id}`]);
    if (policy.limiter === "mcp_reports") spend.push(["reports", `mcp_reports:grant:${mcp.grant.id}`]);
    for (const [name, key] of spend) {
        try {
            await buckets[name].consume(key);
        } catch (error) {
            if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) recordRateLimitThrottled(`mcp_${name}`);
            throw error;
        }
    }
}

const CUSTOMER_ROWS = "customer_rows_per_day";

/** Step 6 (before): clamps a counted list's `limit` to what is left today, or refuses. */
async function clampPii(ctx: HttpContext, mcp: McpRequestContext, pii: McpPii, trx: TransactionClientContract): Promise<void> {
    if (pii.mode !== "count") return;
    const limit = budgetLimitsFor(mcp.grant.role, mcp.policy.budgets)[CUSTOMER_ROWS];
    const used = await lockCounter(trx, budgetSubjectOf(mcp), CUSTOMER_ROWS);
    const remaining = limit - used;
    const qs = ctx.request.qs() as Record<string, unknown>;
    const asked = Number(qs.limit);
    const requested = pii.rows === "one" ? 1 : Number.isInteger(asked) && asked > 0 ? asked : TABLE_VIEW_DEFAULT_LIMIT;
    if (remaining <= 0) {
        const subject = budgetSubjectOf(mcp);
        notifyBudgetHit(subject, CUSTOMER_ROWS);
        throw budgetError({ metric: CUSTOMER_ROWS, limit, used, attempted: requested, approvable: false });
    }
    if (pii.rows !== "one" && requested > remaining) ctx.request.updateQs({ ...qs, limit: String(remaining) });
}

/** The answer as plain JSON (what the client would receive), or `null` for a non-JSON body. */
function plainBody(ctx: HttpContext): Record<string, unknown> | null {
    const body = ctx.response.getBody();
    if (body === null || body === undefined || typeof body !== "object") return null;
    return JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
}

/** The rows a `count` / `mask` policy reads in `body`. */
function rowsAt(
    body: Record<string, unknown>,
    rows: "data" | "data.items" | "data.rows" | "one",
): Array<Record<string, unknown>> {
    const data = body.data;
    if (rows === "one")
        return data !== null && typeof data === "object" && !Array.isArray(data) ? [data as Record<string, unknown>] : [];
    if (rows === "data") return Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    const key = rows === "data.items" ? "items" : "rows";
    const nested = data !== null && typeof data === "object" ? (data as Record<string, unknown>)[key] : undefined;
    return Array.isArray(nested) ? (nested as Array<Record<string, unknown>>) : [];
}

/** Every row of a `mask` route's answer: `data` as a list or one object, and `data.items` / `data.rows`. */
function maskRows(body: Record<string, unknown>): Array<Record<string, unknown>> {
    const data = body.data;
    if (Array.isArray(data)) return data.filter((row): row is Record<string, unknown> => row !== null && typeof row === "object");
    if (data === null || typeof data !== "object") return [];
    return [data as Record<string, unknown>, ...rowsAt(body, "data.items"), ...rowsAt(body, "data.rows")];
}

/** Removes a dotted path (`customer.email`) from `row`. */
function removePath(row: Record<string, unknown>, path: string): void {
    const parts = path.split(".");
    let target: unknown = row;
    for (const part of parts.slice(0, -1)) {
        if (target === null || typeof target !== "object") return;
        target = (target as Record<string, unknown>)[part];
    }
    if (target !== null && typeof target === "object") delete (target as Record<string, unknown>)[parts.at(-1)!];
}

/** Step 6 (after): counts and logs identity rows, or masks them. */
async function settlePii(
    ctx: HttpContext,
    mcp: McpRequestContext,
    pii: McpPii,
    trx: TransactionClientContract,
    state: LogState,
    row: () => RequestLogRow,
): Promise<void> {
    const status = ctx.response.getStatus();
    if (status < 200 || status >= 300 || pii.mode === "none") return;
    const body = plainBody(ctx);
    if (pii.mode === "mask") {
        if (body === null) return;
        for (const item of maskRows(body)) for (const field of pii.fields) removePath(item, field);
        ctx.response.send(body);
        return;
    }
    const rows = body === null ? [] : rowsAt(body, pii.rows);
    /** A row may have no customer (a sales-invoice draft's `customer_id` is `null`): counted, but no id to log. */
    const ids = rows.map((item) => Number(item[pii.idField] ?? 0)).filter((id) => Number.isSafeInteger(id) && id > 0);
    state.piiRows = rows.length;
    state.piiIds = ids;
    if (pii.mode === "count") await addToCounter(trx, budgetSubjectOf(mcp), CUSTOMER_ROWS, rows.length);
    await writeRequestLogInTrx(trx, row());
    state.written = true;
    recordPiiRows(rows.length);
}

/** This request's `Idempotency-Key` (trimmed), or `null`; refuses one that is too long. */
function idempotencyKeyOf(ctx: HttpContext): string | null {
    const key = ctx.request.header(MCP_HEADERS.idempotencyKey)?.trim();
    if (!key) return null;
    if (key.length > IDEMPOTENCY_KEY_MAX) throw AiErrors.fieldForbidden(MCP_HEADERS.idempotencyKey, "too_long");
    return key;
}

function idempotencyHash(ctx: HttpContext, routeName: string): string {
    return createHash("sha256")
        .update(`${routeName}\n${requestHash(ctx)}`, "utf8")
        .digest("hex");
}

/**
 * Answers from the stored row of `key` when there is one: replays a stored answer (`true`), or
 * refuses a different request (409 `E_IDEMPOTENCY_MISMATCH`) or one still in flight (409
 * `E_IDEMPOTENCY_IN_FLIGHT`). `false` when the key is new.
 */
async function replayStored(ctx: HttpContext, key: string, hash: string, trx: TransactionClientContract): Promise<boolean> {
    const stored = (await trx
        .from("admin_idempotency_keys")
        .where("tenant_id", String(ctx.mcp!.grant.tenantId))
        .where("key", key)
        .select("request_sha256", "response_status", "response_body")
        .first()) as { request_sha256: string; response_status: number | null; response_body: unknown } | null;
    if (!stored) return false;
    if (stored.request_sha256 !== hash) throw AiErrors.idempotencyMismatch();
    if (stored.response_status === null) throw AiErrors.idempotencyInFlight();
    ctx.response.header(MCP_HEADERS.idempotencyReplay, "true");
    ctx.response.status(stored.response_status);
    if (stored.response_body === null) ctx.response.send("");
    else ctx.response.send(stored.response_body);
    return true;
}

/**
 * Step 7, first half (run before the plan operation is consumed): a retry of a write that already
 * committed replays its stored answer, so a client whose first answer was lost learns the plan
 * operation was applied instead of getting `E_MCP_PLAN_OP_USED`. `true` when it answered.
 */
async function replayIdempotent(ctx: HttpContext, routeName: string, trx: TransactionClientContract): Promise<boolean> {
    const key = idempotencyKeyOf(ctx);
    if (key === null) return false;
    return replayStored(ctx, key, idempotencyHash(ctx, routeName), trx);
}

/**
 * Step 7: runs `run` once per `Idempotency-Key` of this shop. Returns without running it when a
 * stored answer was replayed.
 */
async function withIdempotency(
    ctx: HttpContext,
    routeName: string,
    trx: TransactionClientContract,
    run: () => Promise<void>,
): Promise<void> {
    const key = idempotencyKeyOf(ctx);
    if (key === null) return run();
    const tenantId = String(ctx.mcp!.grant.tenantId);
    const hash = idempotencyHash(ctx, routeName);
    const inserted = await trx.rawQuery(
        `INSERT INTO admin_idempotency_keys (tenant_id, key, route_name, request_sha256)
         VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING key`,
        [tenantId, key, routeName, hash],
    );
    if ((inserted.rows as unknown[]).length === 0) {
        if (!(await replayStored(ctx, key, hash, trx))) throw AiErrors.idempotencyInFlight();
        return;
    }
    await run();
    const status = ctx.response.getStatus();
    if (status < 200 || status >= 300) return;
    const body = plainBody(ctx);
    await trx
        .from("admin_idempotency_keys")
        .where("tenant_id", tenantId)
        .where("key", key)
        .update({ response_status: status, response_body: body === null ? null : JSON.stringify(body) });
}

/** The error code of a refused answer: the thrown error's, else the first `errors[].code` of the body. */
function errorCodeOf(ctx: HttpContext, error: unknown): string | null {
    if (error instanceof AiError) return error.code;
    if (error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string") {
        return (error as { code: string }).code;
    }
    if (ctx.response.getStatus() < 400) return null;
    const body = ctx.response.getBody() as { errors?: Array<{ code?: unknown }> } | null;
    const code = body?.errors?.[0]?.code;
    return typeof code === "string" ? code : null;
}

function statusOf(ctx: HttpContext, error: unknown): number {
    if (error === undefined) return ctx.response.getStatus();
    const status = (error as { status?: unknown } | null)?.status;
    return typeof status === "number" ? status : 500;
}

/**
 * Runs the MCP policy around the rest of the chain. `precheck` is the first gate's own checks (role,
 * `mcp: "refuse"`, the never-list) so their refusals are logged too.
 */
export async function enforceMcpPolicy(ctx: HttpContext, next: NextFn, precheck: () => void = () => undefined): Promise<unknown> {
    const mcp = ctx.mcp!;
    const startedAt = performance.now();
    const state: LogState = { piiRows: 0, piiIds: null, planOp: null, written: false };
    let thrown: unknown;
    const logRow = (): RequestLogRow => ({
        tenantId: mcp.grant.tenantId,
        grantId: mcp.grant.id,
        userId: mcp.grant.userId,
        clientId: mcp.clientId,
        tool: mcp.tool,
        requestId: mcp.requestId,
        routeName: ctx.route?.name ?? null,
        method: ctx.request.method(),
        status: statusOf(ctx, thrown),
        errorCode: errorCodeOf(ctx, thrown),
        durationMs: performance.now() - startedAt,
        planId: mcp.planRowId ?? null,
        planOp: state.planOp,
        piiRows: state.piiRows,
        piiEntityIds: state.piiIds,
        ip: ctx.request.ip(),
    });
    try {
        precheck();
        const { name, policy } = routePolicy(ctx);
        assertParams(ctx, policy);
        assertFilters(ctx, policy);
        if (policy.access === "write" && mcp.effectiveAccess !== "read_write") throw AiErrors.readOnly();
        stripFresh(ctx);
        mcp.argsSha256 = requestHash(ctx);
        const trx = currentTrx();
        if (policy.access === "write" && (await replayIdempotent(ctx, name, trx))) return undefined;
        await consumePlanOperation(ctx, mcp, name, policy, trx, state);
        await consumeLimiters(mcp, policy);
        if (policy.access === "write") await BudgetService.consumeWrite(mcp);
        await clampPii(ctx, mcp, policy.pii, trx);
        const run = async () => {
            await runAsMcpRequest(mcp, () => next());
            await settlePii(ctx, mcp, policy.pii, trx, state, logRow);
            if (state.planOp !== null && mcp.planRowId) {
                await trx
                    .from("mcp_plan_operations")
                    .where("plan_id", String(mcp.planRowId))
                    .where("tenant_id", String(mcp.grant.tenantId))
                    .where("idx", state.planOp)
                    .update({ response_status: ctx.response.getStatus() });
            }
        };
        if (policy.access === "write") await withIdempotency(ctx, name, trx, run);
        else await run();
    } catch (error) {
        thrown = error;
        throw error;
    } finally {
        if (!state.written) queueRequestLog(logRow());
    }
    return undefined;
}
