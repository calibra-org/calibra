import { z } from "zod";

import { toolError } from "../../api/errors";
import { CAPABILITY_MIN_ROLE } from "../../auth/grant";
import { dateOut, dateOutput } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { planAdminPath, planCall } from "../../plans/apply";
import { conventionsOf, num, ok, text } from "../common";
import type { ToolDefinition } from "../types";

/**
 * `jobs_get` (`docs/mcp.md` §5.2): the status of a long job by its handle. `product_export:<id>`
 * answers the export's progress (never the file or a download token: files are downloaded in the
 * dashboard); `mpl_…` answers a plan's status, its approval link while it waits, and its result once
 * applied.
 */

const PRODUCT_EXPORT = /^product_export:(\d{1,18})$/;
const PLAN = /^mpl_[A-Za-z0-9_-]{22}$/;

const input = z
    .object({
        handle: z
            .string()
            .trim()
            .regex(/^(product_export:\d{1,18}|mpl_[A-Za-z0-9_-]{22})$/)
            .describe("A job handle: product_export:<id> from products_export_start, or a plan_id (mpl_…)."),
    })
    .strict();

const planOutput = z.object({
    id: z.string(),
    kind: z.string(),
    tier: z.number(),
    status: z.string(),
    approval_url: z.string().nullable(),
    expires_at: dateOutput.nullable(),
    operations: z.number(),
    result: z
        .object({
            applied: z.number(),
            skipped: z.array(z.object({ id: z.number(), reason: z.string() })),
            failed: z.array(z.object({ idx: z.number(), error: z.string() })),
        })
        .nullable(),
});

const output = z.object({
    kind: z.string(),
    status: z.string(),
    progress: z.number().min(0).max(100).optional(),
    row_count: z.number().optional(),
    finished_at: dateOutput.nullable().optional(),
    admin_url: z.string(),
    plan: planOutput.optional(),
});
type Output = z.infer<typeof output>;

/** What the model should do next for a plan in `status`. */
function planNext(status: string, kind: string): string {
    if (status === "awaiting_approval") return "Waiting for a shop manager's approval; check again later.";
    if (status === "approved" || status === "previewed") {
        return kind === "customer_export" ? "Read it with customers_export_fetch." : "Apply it with plan_apply.";
    }
    if (status === "applying") {
        return kind === "customer_export" ? "Continue with customers_export_fetch." : "Continue with plan_apply.";
    }
    return "Nothing more to do with this plan.";
}

export const jobsGet: ToolDefinition<typeof input, typeof output> = {
    name: "jobs_get",
    title: "Check a job or plan",
    description:
        "Check a long job / وضعیت کار: a product export's progress (product_export:<id>) or a plan's status (mpl_…): waiting for approval, approved, applied, with its result. Files are downloaded in the dashboard, never here.",
    toolset: "core",
    access: "read",
    capability: null,
    tier: 0,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.mcp.jobs.product_exports.show", "admin.mcp.plans.show"],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const exportMatch = PRODUCT_EXPORT.exec(args.handle);
        if (exportMatch !== null) {
            if (!ctx.grant.capabilities.has("catalog.manage")) {
                throw toolError("ROLE_REQUIRED", "Product exports need the catalog permission.", {
                    required_role: CAPABILITY_MIN_ROLE["catalog.manage"],
                    vars: { required: CAPABILITY_MIN_ROLE["catalog.manage"] },
                });
            }
            const response = await ctx.api.request<{ data?: Record<string, unknown> }>({
                route: "admin.mcp.jobs.product_exports.show",
                method: "GET",
                path: `/api/v1/admin/mcp/jobs/product-exports/${exportMatch[1]}`,
            });
            const row = response.data?.data ?? {};
            const status = text(row.status) ?? "unknown";
            const finished = text(row.finished_at);
            const out: Output = {
                kind: "product_export",
                status,
                progress: Math.round((num(row.progress) ?? 0) * 100),
                row_count: num(row.row_count) ?? 0,
                finished_at: finished === null ? null : dateOut(finished, context.timezone),
                admin_url: ctx.adminUrl(adminPath("productExports")),
            };
            const done = status === "completed" || status === "completed_with_errors";
            return ok(
                out,
                done
                    ? `Product export ${exportMatch[1]} is ${status} (${out.row_count} rows). The file is downloaded in the dashboard: ${out.admin_url}`
                    : `Product export ${exportMatch[1]} is ${status}, ${out.progress}% done. Check again shortly.`,
            );
        }
        if (!PLAN.test(args.handle)) throw toolError("INVALID_INPUT", "Unknown job handle.", { field: "handle" });

        const plan = await planCall(ctx, args.handle, "show");
        const awaiting = plan.status === "awaiting_approval";
        const out: Output = {
            kind: plan.kind,
            status: plan.status,
            admin_url: awaiting && plan.approval_url !== null ? plan.approval_url : ctx.adminUrl(planAdminPath(plan)),
            plan: {
                id: plan.id,
                kind: plan.kind,
                tier: plan.tier,
                status: plan.status,
                approval_url: plan.approval_url,
                expires_at: plan.expires_at === undefined ? null : dateOut(plan.expires_at, context.timezone),
                operations: plan.operations.length,
                result: plan.result,
            },
        };
        const result =
            plan.result === null
                ? ""
                : ` Applied ${plan.result.applied}, skipped ${plan.result.skipped.length}, failed ${plan.result.failed.length}.`;
        return ok(
            out,
            `Plan ${plan.id} (${plan.kind}) is ${plan.status}.${result} ${planNext(plan.status, plan.kind)}\n${out.admin_url}`,
        );
    },
};
