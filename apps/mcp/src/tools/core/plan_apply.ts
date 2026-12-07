import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { applyOperations, planAdminPath, planCall, type PlanWire } from "../../plans/apply";
import { ok, shopOf, shopOutput } from "../common";
import type { ToolContext, ToolDefinition } from "../types";

/**
 * `plan_apply` (`docs/mcp.md` §5.2): apply a plan a `*_preview` tool (or an over-budget write)
 * created, after the merchant agreed. It claims the plan, replays each stored operation with the plan
 * headers, completes it and reports applied, skipped and failed items. A plan still waiting for
 * approval answers its dashboard link and applies nothing; a customer export is read with
 * `customers_export_fetch` instead. A long apply stops between operations before the grant assertion
 * expires, or on a passing refusal (rate limit, lock), and says so; calling again resumes it.
 */

/** Every route a write plan kind may hold (`apps/api/app/services/ai/plan_kinds.ts`). */
export const PLAN_ROUTES = [
    "admin.products.batch",
    "admin.variations.batch",
    "admin.products.patch",
    "admin.products.destroy",
    "admin.coupons.store",
    "admin.coupons.patch",
    "admin.deals.store",
    "admin.deals.update",
    "admin.shippingZones.destroy",
    "admin.shippingMethods.destroy",
    "admin.shippingZoneMethods.destroy",
    "admin.taxRates.destroy",
    "admin.reviews.reply.destroy",
    "admin.shippingCalendar.update",
    "admin.shippingMethods.deliverySlots.update",
] as const;

const input = z
    .object({
        plan_id: z
            .string()
            .regex(/^mpl_[A-Za-z0-9_-]{22}$/)
            .describe("The plan_id a *_preview tool (or an over-budget write) returned."),
    })
    .strict();

const output = z.object({
    status: z.string(),
    applied: z.number(),
    skipped: z.array(z.object({ id: z.number(), reason: z.string() })),
    failed: z.array(z.object({ idx: z.number(), error: z.string() })),
    remaining: z.number().optional(),
    paused: z
        .object({ idx: z.number(), error: z.string(), fix: z.string() })
        .optional()
        .describe("The operation a passing refusal stopped at; it is not failed and the next call replays it."),
    approval_url: z.string().nullable().optional(),
    plan_id: z.string(),
    admin_url: z.string(),
    shop: shopOutput,
});
type Output = z.infer<typeof output>;

/** Statuses that will never apply; the model starts over with the preview. */
const DEAD = new Set(["denied", "expired", "cancelled"]);
/** Statuses with a result already. */
const SETTLED = new Set(["applied", "partially_applied", "failed"]);

function settled(plan: PlanWire, ctx: ToolContext): Output {
    return {
        status: plan.status,
        applied: plan.result?.applied ?? 0,
        skipped: plan.result?.skipped ?? [],
        failed: plan.result?.failed ?? [],
        plan_id: plan.id,
        admin_url: ctx.adminUrl(planAdminPath(plan)),
        shop: shopOf(ctx.grant),
    };
}

function resultText(out: Output): string {
    const lines = [`Plan ${out.plan_id}: ${out.status}. ${out.applied} item(s) applied.`];
    if (out.skipped.length > 0) {
        lines.push(
            `Skipped ${out.skipped.length}: ${out.skipped
                .slice(0, 10)
                .map((entry) => `#${entry.id} (${entry.reason})`)
                .join(", ")}.`,
        );
    }
    if (out.failed.length > 0) {
        lines.push(`Failed operations: ${out.failed.map((entry) => `${entry.idx} (${entry.error})`).join(", ")}.`);
    }
    lines.push(out.admin_url);
    return lines.join("\n");
}

/** Merge the API's result with the ids this call saw skipped (deduplicated by id). */
function mergeSkipped(...lists: Array<Array<{ id: number; reason: string }>>): Array<{ id: number; reason: string }> {
    const seen = new Map<number, { id: number; reason: string }>();
    for (const list of lists) for (const entry of list) if (!seen.has(entry.id)) seen.set(entry.id, entry);
    return [...seen.values()];
}

export const planApply: ToolDefinition<typeof input, typeof output> = {
    name: "plan_apply",
    title: "Apply an agreed plan",
    description:
        "Apply a previewed or approved plan / اعمال تغییرات: runs every change of the plan once and reports applied, skipped and failed items. Call only after the merchant agreed to the preview; a plan waiting for approval returns its dashboard link.",
    toolset: "core",
    access: "write",
    capability: null,
    tier: 2,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.mcp.plans.show", "admin.mcp.plans.claim", "admin.mcp.plans.complete", ...PLAN_ROUTES],
    async handler(args, ctx) {
        const startedAt = Date.now();
        let plan = await planCall(ctx, args.plan_id, "show");
        if (plan.kind === "customer_export") {
            throw toolError("INVALID_INPUT", `Plan ${args.plan_id} is a customer export.`, {
                field: "plan_id",
                fix: "Read it with customers_export_fetch.",
            });
        }
        if (plan.status === "awaiting_approval") {
            const out: Output = {
                ...settled(plan, ctx),
                applied: 0,
                approval_url: plan.approval_url,
                admin_url: plan.approval_url ?? ctx.adminUrl(adminPath("aiApprovals")),
            };
            return ok(
                out,
                `Plan ${plan.id} is waiting for a shop manager's approval${plan.approval_url ? ` at ${plan.approval_url}` : " in the dashboard"}. Give the merchant the link; call plan_apply again after approval.`,
            );
        }
        if (DEAD.has(plan.status)) {
            throw toolError("PLAN_INVALID", `Plan ${plan.id} is ${plan.status} and can no longer be applied.`);
        }
        if (SETTLED.has(plan.status)) {
            const out = settled(plan, ctx);
            return ok(out, `Already done. ${resultText(out)}`);
        }
        if (plan.status === "previewed" || plan.status === "approved") plan = await planCall(ctx, plan.id, "claim");
        if (plan.status !== "applying") {
            throw toolError("PLAN_INVALID", `Plan ${plan.id} is ${plan.status}.`);
        }

        const outcome = await applyOperations(ctx, plan, { startedAt });
        if (outcome.remaining > 0) {
            const out: Output = {
                status: "applying",
                applied: outcome.ranOps,
                skipped: outcome.skipped,
                failed: outcome.failed,
                remaining: outcome.remaining,
                paused: outcome.paused,
                plan_id: plan.id,
                admin_url: ctx.adminUrl(planAdminPath(plan)),
                shop: shopOf(ctx.grant),
            };
            const pause =
                outcome.paused === undefined
                    ? ""
                    : ` Operation ${outcome.paused.idx} paused (${outcome.paused.error}): ${outcome.paused.fix} Nothing failed.`;
            return ok(
                out,
                `Plan ${plan.id} is still applying: ${outcome.ranOps} operation(s) done in this call, ${outcome.remaining} left.${pause} Call plan_apply again with the same plan_id to continue.`,
            );
        }
        const closed = outcome.plan;
        const out: Output = {
            ...settled(closed, ctx),
            admin_url: ctx.adminUrl(planAdminPath(plan)),
            skipped: mergeSkipped(closed.result?.skipped ?? [], outcome.skipped),
            failed: closed.result?.failed ?? outcome.failed,
        };
        return ok(out, resultText(out));
    },
};
