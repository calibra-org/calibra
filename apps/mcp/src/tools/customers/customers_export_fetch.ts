import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { untrustedLine, untrustedLineOutput } from "../../conventions/text";
import { conventionsOf, num, ok, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

/**
 * `customers_export_fetch` (`docs/mcp.md` §5.5): read the next page (≤ 100 rows) of an approved
 * customer export. The API holds the position, the filter and the fields: the model sends only the
 * plan id. The first call after approval claims the plan; the call that serves the last page closes
 * it, so a later call answers `done` without reading anything. A plan still waiting for approval
 * answers its status and no rows.
 */

const PLANS_PATH = "/api/v1/admin/mcp/plans";

const input = z
    .object({
        plan_id: z
            .string()
            .regex(/^mpl_[A-Za-z0-9_-]{22}$/)
            .describe("The plan_id customers_export_preview returned."),
    })
    .strict();

const row = z.object({
    id: z.number(),
    name: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    address: untrustedLineOutput.optional(),
    city: untrustedLineOutput.optional(),
    orders_count: z.number().nullable().optional(),
    total_spent: moneyOutput.nullable().optional(),
    tags: z.array(z.string()).optional(),
});
type ExportRow = z.infer<typeof row>;

const output = z.object({
    rows: z.array(row),
    served: z.number(),
    remaining: z.number(),
    done: z.boolean(),
    plan_status: z.string(),
    approval_url: z.string().nullable().optional(),
});
type Output = z.infer<typeof output>;

type Wire = Record<string, unknown>;

interface PlanWire {
    status?: unknown;
    kind?: unknown;
    approval_url?: unknown;
    export?: { served?: unknown; count?: unknown };
}

async function planCall(ctx: ToolContext, route: string, method: "GET" | "POST", path: string): Promise<Wire> {
    const response = await ctx.api.request<{ data?: Wire }>({ route, method, path });
    return response.data?.data ?? {};
}

function rowOf(entry: Wire, context: ShopContext): ExportRow {
    const out: ExportRow = { id: num(entry.id) ?? 0 };
    if ("name" in entry) out.name = text(entry.name);
    if ("phone" in entry) out.phone = text(entry.phone);
    if ("email" in entry) out.email = text(entry.email);
    if ("address" in entry) out.address = untrustedLine("customer.address", text(entry.address));
    if ("city" in entry) out.city = untrustedLine("customer.address", text(entry.city));
    if ("orders_count" in entry) out.orders_count = num(entry.orders_count);
    if ("total_spent" in entry) out.total_spent = maybeMoneyOut(num(entry.total_spent), context.money);
    if (Array.isArray(entry.tags)) out.tags = (entry.tags as unknown[]).map(text).filter((tag): tag is string => tag !== null);
    return out;
}

/** The answer for a plan that serves no rows now (waiting, finished, refused or expired). */
function idle(plan: PlanWire, status: string): Output {
    const served = num(plan.export?.served) ?? 0;
    const out: Output = { rows: [], served, remaining: 0, done: status !== "awaiting_approval", plan_status: status };
    if (status === "awaiting_approval") {
        out.remaining = Math.max(0, (num(plan.export?.count) ?? 0) - served);
        out.approval_url = text(plan.approval_url);
    }
    return out;
}

function idleText(out: Output, planId: string): string {
    if (out.plan_status === "awaiting_approval") {
        return `Export ${planId} is still waiting for approval${out.approval_url ? ` at ${out.approval_url}` : ""}; try again after a shop manager approves it.`;
    }
    if (out.plan_status === "applied" || out.plan_status === "partially_applied") {
        return `Export ${planId} is complete: ${out.served} row(s) were served. Start a new export with customers_export_preview if more is needed.`;
    }
    return `Export ${planId} is ${out.plan_status}; no rows. Start a new export with customers_export_preview.`;
}

export const customersExportFetch: ToolDefinition<typeof input, typeof output> = {
    name: "customers_export_fetch",
    title: "Read an approved customer export",
    description:
        "Read the next page of an approved customer export / دریافت خروجی مشتری‌ها: up to 100 rows with only the approved columns. Call again until done is true; the server keeps the position.",
    toolset: "customers",
    access: "read",
    capability: "customers.manage",
    tier: 3,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.mcp.plans.show", "admin.mcp.plans.claim", "admin.mcp.plans.export_next", "admin.mcp.plans.complete"],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const path = `${PLANS_PATH}/${args.plan_id}`;
        let plan = (await planCall(ctx, "admin.mcp.plans.show", "GET", path)) as PlanWire;
        if (plan.kind !== undefined && plan.kind !== "customer_export") {
            throw toolError("INVALID_INPUT", `Plan ${args.plan_id} is not a customer export.`, {
                field: "plan_id",
                fix: "Use plan_apply for change plans.",
            });
        }
        let status = text(plan.status) ?? "unknown";
        if (status === "approved") {
            plan = (await planCall(ctx, "admin.mcp.plans.claim", "POST", `${path}/claim`)) as PlanWire;
            status = text(plan.status) ?? "applying";
        }
        if (status !== "applying") {
            const out = idle(plan, status);
            return ok(out, idleText(out, args.plan_id));
        }

        const page = await planCall(ctx, "admin.mcp.plans.export_next", "POST", `${path}/export/next`);
        const rows = (Array.isArray(page.rows) ? (page.rows as Wire[]) : []).map((entry) => rowOf(entry, context));
        const done = page.done === true;
        if (done) {
            const closed = (await planCall(ctx, "admin.mcp.plans.complete", "POST", `${path}/complete`)) as PlanWire;
            status = text(closed.status) ?? "applied";
        }
        const out: Output = {
            rows,
            served: num(page.served) ?? rows.length,
            remaining: num(page.remaining) ?? 0,
            done,
            plan_status: status,
        };
        const preview = rows.slice(0, 5).map((entry) => `- #${entry.id}${entry.name ? ` ${entry.name}` : ""}`);
        const tail = done
            ? "The export is complete."
            : `${out.remaining} row(s) remain; call customers_export_fetch again with the same plan_id.`;
        return ok(
            out,
            [
                `${rows.length} row(s) in this page, ${out.served} served so far.`,
                ...preview,
                tail,
                ctx.adminUrl(adminPath("customers")),
            ].join("\n"),
        );
    },
};
