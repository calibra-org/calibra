import { z } from "zod";

import { toolError } from "../../api/errors";
import { dateOut, dateOutput } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { idInput } from "../catalog/shared";
import { conventionsOf, num, ok } from "../common";
import { createPlan, type PlanOperation, planSampleOutput, sampleOf, skippedOf, skippedOutput } from "../plans";
import type { Capability, ToolDefinition } from "../types";

import { ADMIN, requireCapability } from "./shared";

/**
 * `destructive_preview` (`docs/mcp.md` §5.8): the first step of a delete or a replace-all: deleting a
 * shipping zone, method, zone method, tax rate or a review's reply, or replacing the dispatch
 * calendar or a method's delivery slots. It creates a `destructive` plan; the API renders what the
 * change takes with it (a zone's methods, the zones using a method) from the database. Nothing
 * changes until the merchant agrees and `plan_apply` runs it.
 */

const ACTIONS = [
    "delete_zone",
    "delete_method",
    "delete_zone_method",
    "delete_tax_rate",
    "delete_review_reply",
    "replace_shipping_calendar",
    "replace_delivery_slots",
] as const;
type Action = (typeof ACTIONS)[number];

const input = z
    .object({
        action: z.enum(ACTIONS),
        id: idInput
            .optional()
            .describe(
                "The zone, method, zone method, tax rate or review (delete_review_reply), or the method (replace_delivery_slots).",
            ),
        zone_id: idInput.optional().describe("delete_zone_method: the zone."),
        data: z
            .record(z.string(), z.unknown())
            .optional()
            .describe(
                "Replace actions only: the whole new value. Calendar: { working_days: 1–7[], holidays: YYYY-MM-DD[] }. Delivery slots: { enabled, delivery_days, lead_time_minutes, same_day_cutoff, days_ahead, day_surcharges, closed_dates, windows }.",
            ),
        reason: z.string().trim().max(500).optional().describe("Why, in the merchant's words (shown on the plan)."),
    })
    .strict();

const output = z.object({
    plan_id: z.string(),
    expires_at: dateOutput,
    tier: z.number(),
    rendered: z.object({
        action: z.string(),
        items: z.array(planSampleOutput),
        affected: z.record(z.string(), z.number()),
        skipped: skippedOutput,
    }),
    requires_approval: z.boolean(),
    approval_url: z.string().nullable().optional(),
    admin_url: z.string(),
});

/** The operation and capability of an action. */
export function operationOf(args: z.infer<typeof input>): { operation: PlanOperation; capability: Capability } {
    const needId = (field = "id") => {
        if (args.id === undefined) throw toolError("INVALID_INPUT", `${args.action} needs ${field}.`, { field });
        return args.id;
    };
    const needData = () => {
        if (args.data === undefined)
            throw toolError("INVALID_INPUT", `${args.action} needs data (the whole new value).`, { field: "data" });
        return args.data;
    };
    const remove = (route: string, path: string): PlanOperation => ({ route, method: "DELETE", path, body: null });
    switch (args.action) {
        case "delete_zone":
            return {
                operation: remove("admin.shippingZones.destroy", `${ADMIN}/shipping-zones/${needId()}`),
                capability: "settings.manage",
            };
        case "delete_method":
            return {
                operation: remove("admin.shippingMethods.destroy", `${ADMIN}/shipping-methods/${needId()}`),
                capability: "settings.manage",
            };
        case "delete_zone_method": {
            if (args.zone_id === undefined)
                throw toolError("INVALID_INPUT", "delete_zone_method needs zone_id.", { field: "zone_id" });
            return {
                operation: remove(
                    "admin.shippingZoneMethods.destroy",
                    `${ADMIN}/shipping-zones/${args.zone_id}/methods/${needId()}`,
                ),
                capability: "settings.manage",
            };
        }
        case "delete_tax_rate":
            return {
                operation: remove("admin.taxRates.destroy", `${ADMIN}/tax-rates/${needId()}`),
                capability: "settings.manage",
            };
        case "delete_review_reply":
            return {
                operation: remove("admin.reviews.reply.destroy", `${ADMIN}/reviews/${needId()}/reply`),
                capability: "catalog.manage",
            };
        case "replace_shipping_calendar":
            return {
                operation: {
                    route: "admin.shippingCalendar.update",
                    method: "PUT",
                    path: `${ADMIN}/shipping-calendar`,
                    body: needData(),
                },
                capability: "settings.manage",
            };
        case "replace_delivery_slots":
            return {
                operation: {
                    route: "admin.shippingMethods.deliverySlots.update",
                    method: "PUT",
                    path: `${ADMIN}/shipping-methods/${needId()}/delivery-slots`,
                    body: needData(),
                },
                capability: "settings.manage",
            };
    }
}

function pageOf(action: Action): "reviews" | "taxRates" | "shipping" {
    if (action === "delete_review_reply") return "reviews";
    if (action === "delete_tax_rate") return "taxRates";
    return "shipping";
}

export const destructivePreview: ToolDefinition<typeof input, typeof output> = {
    name: "destructive_preview",
    title: "Preview a delete or replace",
    description:
        "Preview deleting a shipping zone, method, zone method, tax rate or review reply, or replacing the dispatch calendar or a method's delivery slots / حذف یا جایگزینی. Returns a plan_id and what it affects; nothing changes until plan_apply after the merchant agrees.",
    toolset: "settings",
    access: "write",
    capability: ["settings.manage", "catalog.manage"],
    tier: 2,
    annotations: { readOnlyHint: true, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: [
        "admin.mcp.plans.store",
        "admin.shippingZones.destroy",
        "admin.shippingMethods.destroy",
        "admin.shippingZoneMethods.destroy",
        "admin.taxRates.destroy",
        "admin.reviews.reply.destroy",
        "admin.shippingCalendar.update",
        "admin.shippingMethods.deliverySlots.update",
    ],
    async handler(args, ctx) {
        const { operation, capability } = operationOf(args);
        requireCapability(ctx, capability, args.action);
        if (operation.method === "DELETE" && args.data !== undefined) {
            throw toolError("INVALID_INPUT", "data is for the replace actions only.", { field: "data" });
        }
        const context = await conventionsOf(ctx);
        const plan = await createPlan(ctx, {
            kind: "destructive",
            tool: "destructive_preview",
            operations: [operation],
            ...(args.reason === undefined ? {} : { ai_note: args.reason }),
        });
        const affected = Object.fromEntries(
            Object.entries((plan.rendered as { affected?: Record<string, unknown> }).affected ?? {})
                .map(([key, value]) => [key, num(value)] as const)
                .filter((entry): entry is readonly [string, number] => entry[1] !== null),
        );
        const items = sampleOf(plan, context, 5);
        const skipped = skippedOf(plan);
        const requiresApproval = plan.tier === 3;
        const adminUrl = ctx.adminUrl(adminPath(pageOf(args.action)));
        const out = {
            plan_id: plan.id,
            expires_at: dateOut(plan.expires_at, context.timezone),
            tier: plan.tier,
            rendered: { action: args.action, items, affected, skipped },
            requires_approval: requiresApproval,
            approval_url: plan.approval_url,
            admin_url: adminUrl,
        };
        const target = items[0];
        const lines = [
            skipped.length > 0
                ? `Nothing to ${args.action.replace(/_/g, " ")}: the target no longer exists.`
                : `Plan ${plan.id}: ${args.action.replace(/_/g, " ")}${target === undefined ? "" : ` ${target.kind} ${target.id}${target.name === null ? "" : ` «${target.name}»`}`}.`,
        ];
        const effects = Object.entries(affected).filter(([, count]) => count > 0);
        if (effects.length > 0) lines.push(`It also affects: ${effects.map(([key, count]) => `${count} ${key}`).join(", ")}.`);
        lines.push(
            requiresApproval
                ? `It needs approval in the dashboard: ${plan.approval_url ?? adminUrl}; then call plan_apply with plan_id ${plan.id}.`
                : `Show this to the merchant; call plan_apply with plan_id ${plan.id} only after they agree (expires in 15 minutes).`,
        );
        return ok(out, lines.join("\n"));
    },
};
