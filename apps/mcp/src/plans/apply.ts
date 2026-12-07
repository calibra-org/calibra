import { ToolError } from "../api/errors";
import { adminPath, type AdminPage } from "../conventions/links";
import { num, text } from "../tools/common";
import type { ApiRequest, ToolContext } from "../tools/types";

/**
 * The apply engine behind `plan_apply` (`docs/mcp.md` §4.6, §5.2, §7.2). `apps/mcp` keeps no state,
 * so the plan's own reads (`show`, `claim`) carry each operation's stored request; the engine replays
 * every unconsumed operation exactly as the API hashed it, with `X-Raayti-Mcp-Plan` and
 * `X-Raayti-Mcp-Op`, then completes the plan. An apply that runs out of time stops between
 * operations and leaves the plan `applying`; the next call resumes from the first unconsumed one.
 */

export const PLANS_PATH = "/api/v1/admin/mcp/plans";

/**
 * How long one call keeps applying. The grant assertion lives 60 s from introspection (§4.8); the
 * engine stops issuing operations well before, and the model calls `plan_apply` again.
 */
export const APPLY_SLICE_MS = 40_000;

/**
 * The quietest a long apply stays: a progress notification goes out at least this often while
 * operations run (Caddy drops a stream idle for 5 min; `apps/mcp/AGENTS.md` spike notes), and never
 * more often, so a fast apply sends one at the start and none between operations.
 */
export const PROGRESS_INTERVAL_MS = 60_000;

/** One operation as the grant's plan reads answer it. */
export interface PlanOperationWire {
    idx: number;
    route: string;
    item_count: number;
    method?: string;
    path?: string;
    body?: Record<string, unknown> | null;
    consumed?: boolean;
}

/** The parts of `McpPlan` the engine reads. */
export interface PlanWire {
    id: string;
    kind: string;
    status: string;
    tier: number;
    approval_url: string | null;
    expires_at?: string;
    operations: PlanOperationWire[];
    result: {
        applied: number;
        skipped: Array<{ id: number; reason: string }>;
        failed: Array<{ idx: number; error: string }>;
    } | null;
}

/** What one call achieved. */
export interface ApplyOutcome {
    plan: PlanWire;
    /** Operations this call ran with a 2xx answer. */
    ranOps: number;
    /** Ids a batch answer left out (missing products or variations). */
    skipped: Array<{ id: number; reason: string }>;
    failed: Array<{ idx: number; error: string }>;
    /** Operations still unconsumed when the slice ran out; the plan stays `applying`. */
    remaining: number;
}

function readPlan(body: unknown): PlanWire {
    const data = (body as { data?: Record<string, unknown> } | null)?.data ?? {};
    const operations = Array.isArray(data.operations) ? (data.operations as PlanOperationWire[]) : [];
    return {
        id: text(data.id) ?? "",
        kind: text(data.kind) ?? "unknown",
        status: text(data.status) ?? "unknown",
        tier: num(data.tier) ?? 2,
        approval_url: text(data.approval_url),
        expires_at: text(data.expires_at) ?? undefined,
        operations: operations.map((operation) => ({ ...operation, idx: num(operation.idx) ?? 0 })),
        result: (data.result ?? null) as PlanWire["result"],
    };
}

/** `GET /mcp/plans/:id`, `POST …/claim` or `POST …/complete`. */
export async function planCall(ctx: ToolContext, planId: string, action: "show" | "claim" | "complete"): Promise<PlanWire> {
    const base = `${PLANS_PATH}/${planId}`;
    const request: ApiRequest =
        action === "show"
            ? { route: "admin.mcp.plans.show", method: "GET", path: base }
            : { route: `admin.mcp.plans.${action}`, method: "POST", path: `${base}/${action}` };
    const response = await ctx.api.request(request);
    return readPlan(response.data);
}

/** The path and query of a stored target (`/x?force=1` keeps its query, which is part of the hash). */
export function splitTarget(target: string): { path: string; query?: Record<string, string> } {
    const mark = target.indexOf("?");
    if (mark === -1) return { path: target };
    const query: Record<string, string> = {};
    for (const [key, value] of new URLSearchParams(target.slice(mark + 1))) query[key] = value;
    return { path: target.slice(0, mark), query };
}

/** Ids a batch body asked for, by answer key (`update` → `updated`, `delete` → `deleted`). */
function requestedIds(body: Record<string, unknown> | null | undefined): Array<{ key: "updated" | "deleted"; ids: number[] }> {
    if (body === null || body === undefined) return [];
    const out: Array<{ key: "updated" | "deleted"; ids: number[] }> = [];
    for (const [field, key] of [
        ["update", "updated"],
        ["delete", "deleted"],
    ] as const) {
        const items = body[field];
        if (!Array.isArray(items)) continue;
        const ids = items
            .map((item) => (typeof item === "object" && item !== null ? num((item as { id?: unknown }).id) : num(item)))
            .filter((id): id is number => id !== null);
        if (ids.length > 0) out.push({ key, ids });
    }
    return out;
}

/**
 * The ids a batch route silently left out: the API skips missing ids in a batch, so the engine
 * compares the requested ids with `data.updated` / `data.deleted` (§5.2).
 */
export function skippedIds(body: Record<string, unknown> | null | undefined, answer: unknown): number[] {
    const data = (answer as { data?: Record<string, unknown> } | null)?.data;
    if (data === undefined || data === null || typeof data !== "object") return [];
    const missing: number[] = [];
    for (const { key, ids } of requestedIds(body)) {
        const done = data[key];
        if (!Array.isArray(done)) continue;
        const seen = new Set(done.map((id) => num(id)));
        for (const id of ids) if (!seen.has(id)) missing.push(id);
    }
    return missing;
}

/** Codes after which the plan itself can take no more operations (expired, settled, not this plan's turn). */
function stopsTheApply(error: ToolError): boolean {
    return (
        error.payload.code === "PLAN_INVALID" || error.payload.code === "AI_DISABLED" || error.payload.code === "SHOP_UNAVAILABLE"
    );
}

/**
 * Replay the unconsumed operations of an `applying` plan, then complete it once none is left.
 * `startedAt` is when the MCP request started (the assertion's clock); `now` is injectable for tests.
 */
export async function applyOperations(
    ctx: ToolContext,
    plan: PlanWire,
    options: { startedAt: number; now?: () => number; sliceMs?: number },
): Promise<ApplyOutcome> {
    const now = options.now ?? Date.now;
    const slice = options.sliceMs ?? APPLY_SLICE_MS;
    const pending = plan.operations.filter((operation) => operation.consumed !== true);
    const total = plan.operations.length;
    let done = total - pending.length;
    const skipped: ApplyOutcome["skipped"] = [];
    const failed: ApplyOutcome["failed"] = [];
    let ranOps = 0;
    let lastProgress = now();
    let stopped = false;
    let index = 0;

    await ctx.progress(done, total, `Applying plan ${plan.id}`);
    for (; index < pending.length; index += 1) {
        if (now() - options.startedAt >= slice || ctx.signal.aborted) break;
        const operation = pending[index]!;
        if (operation.method === undefined || operation.path === undefined) {
            throw new Error(`plan ${plan.id} operation ${operation.idx} came without its request`);
        }
        const target = splitTarget(operation.path);
        try {
            const response = await ctx.api.request({
                route: operation.route,
                method: operation.method as ApiRequest["method"],
                path: target.path,
                query: target.query,
                body: operation.body ?? undefined,
                operationIndex: operation.idx,
                plan: { publicId: plan.id, op: operation.idx },
            });
            ranOps += 1;
            for (const id of skippedIds(operation.body, response.data)) skipped.push({ id, reason: "not_found" });
        } catch (error) {
            if (!(error instanceof ToolError)) throw error;
            failed.push({ idx: operation.idx, error: error.payload.code });
            if (stopsTheApply(error)) {
                stopped = true;
                index += 1;
                break;
            }
        }
        done += 1;
        if (now() - lastProgress >= PROGRESS_INTERVAL_MS) {
            lastProgress = now();
            await ctx.progress(done, total, `Applied ${done} of ${total} operation(s)`);
        }
    }

    const remaining = stopped ? 0 : pending.length - index;
    if (remaining > 0) return { plan, ranOps, skipped, failed, remaining };
    const closed = await planCall(ctx, plan.id, "complete");
    await ctx.progress(total, total, `Plan ${plan.id} ${closed.status}`);
    return { plan: closed, ranOps, skipped, failed, remaining: 0 };
}

/** The dashboard page a plan's change shows on, from its first operation's route. */
export function planAdminPage(plan: Pick<PlanWire, "operations">): AdminPage {
    const route = plan.operations[0]?.route ?? "";
    if (route.startsWith("admin.products.") || route.startsWith("admin.variations.")) return "products";
    if (route.startsWith("admin.coupons.")) return "coupons";
    if (route.startsWith("admin.deals.")) return "deals";
    if (route.startsWith("admin.taxRates.")) return "taxRates";
    if (route.startsWith("admin.reviews.")) return "reviews";
    if (route.startsWith("admin.shipping")) return "shipping";
    return "dashboard";
}

/** {@link planAdminPage} as a shop-relative path. */
export function planAdminPath(plan: Pick<PlanWire, "operations">): string {
    return adminPath(planAdminPage(plan));
}
