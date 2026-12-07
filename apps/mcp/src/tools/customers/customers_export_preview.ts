import { z } from "zod";

import { toolError } from "../../api/errors";
import { dateInput, dateOut, dateOutput, parseDayInput } from "../../conventions/dates";
import { conventionsOf, num, ok, READ_ANNOTATIONS } from "../common";
import { PLANS_STORE_ROUTE } from "../plans";
import type { ToolDefinition } from "../types";

import { CUSTOMER_STATUSES } from "./shared";

/**
 * `customers_export_preview` (`docs/mcp.md` §5.5, §4.6): propose a customer export as a
 * `customer_export` plan. The API counts the matching customers and always asks a shop manager to
 * approve it in the dashboard (tier 3); after approval `customers_export_fetch` pages through the
 * rows. The filter and the fields are fixed here: nothing sent later can widen them.
 */

export const EXPORT_FIELDS = ["name", "phone", "email", "address", "city", "orders_count", "total_spent", "tags"] as const;

const input = z
    .object({
        query: z
            .object({
                q: z.string().trim().min(1).max(200).optional().describe("Name, phone or email contains."),
                tag_ids: z
                    .array(z.number().int().positive())
                    .min(1)
                    .max(50)
                    .optional()
                    .describe("Customer tag ids; any of them."),
                status: z.enum(CUSTOMER_STATUSES).optional(),
                has_orders: z.boolean().optional(),
                created_from: dateInput.optional().describe("Joined on or after this day (Jalali or ISO)."),
                created_to: dateInput.optional().describe("Joined on or before this day."),
            })
            .strict()
            .describe("Which customers; empty means all."),
        fields: z
            .array(z.enum(EXPORT_FIELDS))
            .min(1)
            .max(EXPORT_FIELDS.length)
            .describe("The columns to export; ask only for what the task needs."),
        reason: z.string().trim().min(1).max(500).optional().describe("Why the export is needed; shown to the approver."),
    })
    .strict();

const output = z.object({
    plan_id: z.string(),
    count: z.number(),
    fields: z.array(z.string()),
    requires_approval: z.boolean(),
    approval_url: z.string().nullable(),
    expires_at: dateOutput,
});

interface PlanWire {
    id?: unknown;
    tier?: unknown;
    approval_url?: unknown;
    expires_at?: unknown;
    rendered?: { count?: unknown };
    export?: { fields?: unknown; count?: unknown };
}

export const customersExportPreview: ToolDefinition<typeof input, typeof output> = {
    name: "customers_export_preview",
    title: "Propose a customer export",
    description:
        "Propose a customer export / خروجی مشتری‌ها: a filter and the columns. Counts the customers and creates a request a shop manager approves in the dashboard; after approval, read the rows with customers_export_fetch.",
    toolset: "customers",
    access: "read",
    capability: "customers.manage",
    tier: 3,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: [PLANS_STORE_ROUTE],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const query: Record<string, unknown> = {};
        const { created_from, created_to, ...rest } = args.query;
        for (const [key, value] of Object.entries(rest)) if (value !== undefined) query[key] = value;
        if (created_from !== undefined) query.created_from = parseDayInput(created_from, context.timezone);
        if (created_to !== undefined) query.created_to = parseDayInput(created_to, context.timezone);
        if (
            typeof query.created_from === "string" &&
            typeof query.created_to === "string" &&
            query.created_from > query.created_to
        ) {
            throw toolError("INVALID_INPUT", "created_from is after created_to.", { field: "query.created_from" });
        }
        const fields = EXPORT_FIELDS.filter((field) => args.fields.includes(field));
        const response = await ctx.api.request<{ data?: PlanWire }>({
            route: PLANS_STORE_ROUTE,
            method: "POST",
            path: "/api/v1/admin/mcp/plans",
            body: {
                kind: "customer_export",
                tool: "customers_export_preview",
                query,
                fields,
                ...(args.reason === undefined ? {} : { ai_note: args.reason }),
            },
        });
        const plan = response.data?.data ?? {};
        if (typeof plan.id !== "string") throw new Error("plans.store answered without a plan");
        const count = num(plan.export?.count) ?? num(plan.rendered?.count) ?? 0;
        const approvalUrl = typeof plan.approval_url === "string" ? plan.approval_url : null;
        const expires = typeof plan.expires_at === "string" ? plan.expires_at : context.now.toISOString();
        const out = {
            plan_id: plan.id,
            count,
            fields: Array.isArray(plan.export?.fields) ? (plan.export.fields as string[]) : [...fields],
            requires_approval: true,
            approval_url: approvalUrl,
            expires_at: dateOut(expires, context.timezone),
        };
        return ok(
            out,
            `Export of ${count} customer(s) (${out.fields.join(", ")}) waits for approval: plan ${out.plan_id}. Give the merchant ${approvalUrl ?? "the dashboard approvals page"}; after a shop manager approves it, call customers_export_fetch with plan_id ${out.plan_id}.`,
        );
    },
};
