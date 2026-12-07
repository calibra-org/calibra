import { z } from "zod";

import { ToolError } from "../api/errors";
import { dateOut, dateOutput } from "../conventions/dates";
import { moneyOut, moneyOutput } from "../conventions/money";

import { num, text } from "./common";
import type { ShopContext } from "./shop_context";
import type { ApiRequest, ToolContext } from "./types";

/**
 * Plans from the tool side (`docs/mcp.md` §4.6, §7.2): a `*_preview` tool, or a tier-1 write that
 * answered an approvable `E_AI_BUDGET_EXCEEDED`, proposes operations with `POST /mcp/plans`. The API
 * validates them against each route's validators and the kind's change set, renders the diff from
 * the database and decides the tier; nothing computed here is trusted. `plan_apply` applies a plan.
 */

export const PLANS_STORE_ROUTE = "admin.mcp.plans.store";
const PLANS_PATH = "/api/v1/admin/mcp/plans";

/** The write plan kinds (`plan_types.ts` `PLAN_KINDS` without `customer_export`). */
export type WritePlanKind = "products_bulk" | "variations_bulk" | "destructive" | "over_budget";

/** One proposed operation; `route` must be a `MCP_ROUTE_POLICY` route the kind lists. */
export interface PlanOperation {
    route: string;
    method: "POST" | "PUT" | "PATCH" | "DELETE";
    path: string;
    body: Record<string, unknown> | null;
}

/** The parts of the API's `McpPlan` the tools read. */
export interface McpPlanWire {
    id: string;
    tier: number;
    status: string;
    approval_reason: string | null;
    expires_at: string;
    approval_url: string | null;
    rendered: {
        count?: number;
        items?: Array<{ entity_kind?: string; entity_id?: number; name?: string | null; before?: unknown; after?: unknown }>;
        rial_delta?: number;
        skipped?: Array<{ entity_kind?: string; entity_id?: number; reason?: string }>;
        budgets?: Array<{ metric?: string; limit?: number; used?: number; attempted?: number; over?: boolean }>;
    };
}

/** Create a plan (`POST /mcp/plans`); `operationIndex` keeps its idempotency key apart from the tool's other writes. */
export async function createPlan(
    ctx: ToolContext,
    plan: { kind: WritePlanKind; tool: string; operations: PlanOperation[]; ai_note?: string },
    operationIndex = 0,
): Promise<McpPlanWire> {
    const response = await ctx.api.request<{ data?: McpPlanWire }>({
        route: PLANS_STORE_ROUTE,
        method: "POST",
        path: PLANS_PATH,
        body: plan,
        operationIndex,
    });
    const data = response.data?.data;
    if (data === undefined || typeof data.id !== "string") throw new Error("plans.store answered without a plan");
    return data;
}

/** Whether `error` is an over-budget refusal a person can approve (§5.1 last rule). */
export function isApprovableBudget(error: unknown): error is ToolError {
    return error instanceof ToolError && error.payload.code === "BUDGET_EXCEEDED" && error.payload.approvable === true;
}

/** The approval fields a tier-1 write answers instead of an error when its change went over budget. */
export const approvalFields = {
    requires_approval: z.boolean().optional(),
    plan_id: z.string().optional(),
    approval_url: z.string().nullable().optional(),
    expires_at: dateOutput.optional(),
};

/** {@link approvalFields} of a created plan. */
export function approvalOf(plan: McpPlanWire, context: ShopContext) {
    return {
        requires_approval: plan.tier === 3,
        plan_id: plan.id,
        approval_url: plan.approval_url,
        expires_at: dateOut(plan.expires_at, context.timezone),
    };
}

/**
 * Run a tier-1 write; when the API refuses it as over an approvable budget, propose the same
 * operation as an `over_budget` plan instead (§4.6). `operation` is `null` when the change cannot
 * be planned as sent (fields outside the route's change set): the refusal then stands, with a fix.
 */
export async function writeOrPlan<T>(
    ctx: ToolContext,
    tool: string,
    write: () => Promise<T>,
    operation: PlanOperation | null,
    planIndex = 1,
): Promise<{ done: T } | { plan: McpPlanWire }> {
    try {
        return { done: await write() };
    } catch (error) {
        if (!isApprovableBudget(error)) throw error;
        if (operation === null) {
            throw new ToolError({
                ...error.payload,
                fix: "Over a daily limit. Send only the price, sale, status, category or tag change on its own so it can be approved in the dashboard.",
            });
        }
        return { plan: await createPlan(ctx, { kind: "over_budget", tool, operations: [operation] }, planIndex) };
    }
}

/** The approval text block of an over-budget plan. */
export function approvalText(plan: McpPlanWire): string {
    return plan.tier === 3
        ? `Over today's AI limit: this change needs approval. Plan ${plan.id} waits for a shop manager at ${plan.approval_url ?? "the dashboard"}; after approval, call plan_apply with plan_id ${plan.id}.`
        : `Plan ${plan.id} is ready; show the merchant the change and call plan_apply with plan_id ${plan.id} after they agree.`;
}

/** Rendered fields that hold integer Rial. */
const MONEY_KEYS = new Set(["regular_price", "sale_price", "effective_price", "deal_price", "amount_minor"]);

const renderedValue = z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    moneyOutput,
    z.array(z.unknown()),
    z.record(z.string(), z.unknown()),
]);

export const renderedSideOutput = z.record(z.string(), renderedValue);

/** One side of a rendered item, with the Rial fields as `{ rial, toman, display }`. */
export function renderSide(value: unknown, context: ShopContext): z.infer<typeof renderedSideOutput> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    const out: z.infer<typeof renderedSideOutput> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        const amount = num(entry);
        if (MONEY_KEYS.has(key) && amount !== null) out[key] = moneyOut(amount, context.money);
        else if (entry === undefined) continue;
        else out[key] = entry as z.infer<typeof renderedValue>;
    }
    return out;
}

export const planSampleOutput = z.object({
    id: z.number(),
    kind: z.string(),
    name: z.string().nullable(),
    before: renderedSideOutput,
    after: renderedSideOutput,
});

/** Up to `max` rendered items, Rial fields converted. */
export function sampleOf(plan: McpPlanWire, context: ShopContext, max = 20): Array<z.infer<typeof planSampleOutput>> {
    return (plan.rendered.items ?? []).slice(0, max).map((item) => ({
        id: num(item.entity_id) ?? 0,
        kind: text(item.entity_kind) ?? "item",
        name: text(item.name),
        before: renderSide(item.before, context),
        after: renderSide(item.after, context),
    }));
}

export const skippedOutput = z.array(z.object({ id: z.number(), kind: z.string(), reason: z.string() }));

export function skippedOf(plan: McpPlanWire): z.infer<typeof skippedOutput> {
    return (plan.rendered.skipped ?? []).map((entry) => ({
        id: num(entry.entity_id) ?? 0,
        kind: text(entry.entity_kind) ?? "item",
        reason: text(entry.reason) ?? "skipped",
    }));
}

/** An API request for one plan operation as a direct (tier-1) call. */
export function directRequest(operation: PlanOperation, extra: Partial<ApiRequest> = {}): ApiRequest {
    return {
        route: operation.route,
        method: operation.method,
        path: operation.path,
        body: operation.body ?? undefined,
        ...extra,
    };
}
