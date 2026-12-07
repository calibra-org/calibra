import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyInput, moneyOutput, toRial } from "../../conventions/money";
import { dataOf, idInput } from "../catalog/shared";
import { conventionsOf, num, ok, optional, requestIdInput, shopOf, shopOutput, text } from "../common";
import { approvalFields, approvalOf, approvalText, type PlanOperation, writeOrPlan } from "../plans";
import type { ToolDefinition } from "../types";

import { COUPON_TYPES, COUPONS_PATH, couponLine, couponOf, couponOutput } from "./coupons";
import { windowInput, windowIso } from "./shared";

/**
 * `coupon_upsert` (`docs/mcp.md` §5.6): create a coupon, or change one by id. A discount over the
 * owner's coupon limits answers an approvable `BUDGET_EXCEEDED`, which becomes an `over_budget`
 * plan (§4.6). Email restrictions are shoppers' addresses and never set here. `dry_run_cart` runs
 * the storefront's eligibility check on a synthetic cart after the write (no order is created).
 */

const input = z
    .object({
        id: idInput.optional().describe("The coupon to change; omit to create one."),
        code: z
            .string()
            .trim()
            .min(2)
            .max(64)
            .regex(/^\S+$/)
            .optional()
            .describe("Required to create (no spaces); a code cannot change later."),
        type: z
            .enum(COUPON_TYPES)
            .optional()
            .describe("Required to create: percent, fixed_cart, fixed_product or free_shipping."),
        percent: z.number().min(1).max(100).optional().describe("For type percent."),
        amount: moneyInput.optional().describe("For fixed_cart / fixed_product."),
        min_spend: moneyInput.nullable().optional().describe("Minimum cart subtotal; null clears it."),
        max_spend: moneyInput.nullable().optional().describe("Maximum cart subtotal; null clears it."),
        usage_limit: z.number().int().min(1).nullable().optional().describe("Total uses; null = unlimited."),
        usage_limit_per_customer: z.number().int().min(1).nullable().optional(),
        window: windowInput.optional().describe("When the coupon works (ISO or Jalali)."),
        product_ids: z.array(idInput).max(200).optional().describe("Only these products (replaces the list; [] clears it)."),
        category_ids: z.array(idInput).max(200).optional().describe("Only these categories (replaces the list; [] clears it)."),
        exclude_sale_items: z.boolean().optional(),
        individual_use: z.boolean().optional().describe("Cannot be combined with other coupons."),
        enabled: z.boolean().optional().describe("false disables the coupon (غیرفعال)."),
        description: z.string().trim().max(2000).nullable().optional().describe("Internal description (Persian)."),
        dry_run_cart: z
            .object({
                lines: z
                    .array(z.object({ product_id: idInput, qty: z.number().int().min(1).max(1000) }).strict())
                    .min(1)
                    .max(20),
            })
            .strict()
            .optional()
            .describe("Test the saved coupon against this cart (no order is created)."),
        request_id: requestIdInput,
    })
    .strict();

const output = z.object({
    coupon: couponOutput.optional(),
    created: z.boolean(),
    test: z
        .object({
            applies: z.boolean(),
            discount: moneyOutput.nullable(),
            subtotal: moneyOutput.nullable(),
            reason: z.string().nullable(),
        })
        .optional(),
    admin_url: z.string(),
    shop: shopOutput,
    ...approvalFields,
});

type Body = Record<string, unknown>;
type Args = z.infer<typeof input>;

/** The coupon body (only the given fields), as the coupon validators take it. */
export function couponBody(args: Args, timeZone: string): Body {
    const body: Body = {};
    if (args.id === undefined) body.code = args.code?.toUpperCase();
    if (args.type !== undefined) body.discount_type = args.type;
    if (args.percent !== undefined) body.amount_percent = args.percent;
    if (args.amount !== undefined) body.amount_minor = toRial(args.amount, "amount");
    if (args.min_spend !== undefined) body.minimum_amount = args.min_spend === null ? null : toRial(args.min_spend, "min_spend");
    if (args.max_spend !== undefined) body.maximum_amount = args.max_spend === null ? null : toRial(args.max_spend, "max_spend");
    if (args.usage_limit !== undefined) body.usage_limit_global = args.usage_limit;
    if (args.usage_limit_per_customer !== undefined) body.usage_limit_per_user = args.usage_limit_per_customer;
    const window = windowIso(args.window, timeZone);
    if (window.from !== undefined) body.starts_at = window.from;
    if (window.to !== undefined) body.expires_at = window.to;
    if (args.product_ids !== undefined)
        body.product_constraints = args.product_ids.map((id) => ({ product_id: id, mode: "include" }));
    if (args.category_ids !== undefined) {
        body.category_constraints = args.category_ids.map((id) => ({ category_id: id, mode: "include" }));
    }
    if (args.exclude_sale_items !== undefined) body.exclude_sale_items = args.exclude_sale_items;
    if (args.individual_use !== undefined) body.individual_use = args.individual_use;
    if (args.enabled !== undefined) body.status = args.enabled ? "active" : "disabled";
    if (args.description !== undefined) body.translations = [{ locale: "fa", description: args.description }];
    if (args.type === "free_shipping") body.free_shipping = true;
    return body;
}

function checkCreate(args: Args): void {
    if (args.code === undefined) throw toolError("INVALID_INPUT", "A new coupon needs a code.", { field: "code" });
    if (args.type === undefined) throw toolError("INVALID_INPUT", "A new coupon needs a type.", { field: "type" });
    if (args.type === "percent" && args.percent === undefined) {
        throw toolError("INVALID_INPUT", "A percent coupon needs percent.", { field: "percent" });
    }
    if ((args.type === "fixed_cart" || args.type === "fixed_product") && args.amount === undefined) {
        throw toolError("INVALID_INPUT", "A fixed coupon needs amount.", { field: "amount" });
    }
}

export const couponUpsert: ToolDefinition<typeof input, typeof output> = {
    name: "coupon_upsert",
    title: "Create or change a coupon",
    description:
        "Create or change a coupon / کد تخفیف: percent, fixed cart or product amount, or free shipping, with spend limits, usage limits, a window and product or category limits. Optionally test it on a sample cart. A discount over the shop's AI limit returns an approval plan instead.",
    toolset: "marketing",
    access: "write",
    capability: "marketing.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.coupons.store", "admin.coupons.patch", "admin.coupons.test", "admin.mcp.plans.store"],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const creating = args.id === undefined;
        if (creating) checkCreate(args);
        const body = couponBody(args, context.timezone);
        if (!creating && Object.keys(body).length === 0 && args.dry_run_cart === undefined) {
            throw toolError("INVALID_INPUT", "Nothing to change.", { fix: "Pass at least one field to change." });
        }
        const shop = shopOf(ctx.grant);

        let row: Body | null = null;
        if (creating || Object.keys(body).length > 0) {
            const path = creating ? COUPONS_PATH : `${COUPONS_PATH}/${args.id}`;
            const operation: PlanOperation = {
                route: creating ? "admin.coupons.store" : "admin.coupons.patch",
                method: creating ? "POST" : "PATCH",
                path,
                body,
            };
            const result = await writeOrPlan(
                ctx,
                "coupon_upsert",
                () => ctx.api.request({ route: operation.route, method: operation.method, path, body }),
                operation,
            );
            if ("plan" in result) {
                const adminUrl = result.plan.approval_url ?? ctx.adminUrl(adminPath("coupons"));
                return ok(
                    { created: false, admin_url: adminUrl, shop, ...approvalOf(result.plan, context) },
                    approvalText(result.plan),
                );
            }
            row = dataOf(result.done.data);
        }

        const couponId = row === null ? (args.id ?? 0) : (num(row.id) ?? args.id ?? 0);
        const coupon = row === null ? undefined : couponOf(row, ctx, context);
        let test: z.infer<typeof output>["test"];
        if (args.dry_run_cart !== undefined) {
            const answer = await optional(() =>
                ctx.api.request<{ data?: Body }>({
                    route: "admin.coupons.test",
                    method: "POST",
                    path: `${COUPONS_PATH}/${couponId}/test`,
                    body: {
                        line_items: args.dry_run_cart!.lines.map((line) => ({ product_id: line.product_id, quantity: line.qty })),
                    },
                    operationIndex: 1,
                }),
            );
            const data = answer?.data?.data ?? {};
            const calculation = (data.calculation ?? {}) as Body;
            test = {
                applies: data.eligible === true,
                discount: maybeMoneyOut(num(calculation.discount_minor), context.money),
                subtotal: maybeMoneyOut(num(calculation.items_subtotal_minor), context.money),
                reason: answer === null ? "the test could not run" : (text(data.reason_message) ?? text(data.reason)),
            };
        }

        const adminUrl = coupon?.admin_url ?? ctx.adminUrl(adminPath("coupon", { id: couponId }));
        const lines = [
            coupon === undefined ? `Coupon ${couponId}:` : `${creating ? "Created" : "Updated"} coupon:\n${couponLine(coupon)}`,
        ];
        if (test !== undefined) {
            lines.push(
                test.applies
                    ? `Test cart: applies, discount ${test.discount?.display ?? "0"}.`
                    : `Test cart: does not apply (${test.reason ?? "unknown"}).`,
            );
        }
        lines.push(adminUrl);
        return ok({ coupon, created: creating, test, admin_url: adminUrl, shop }, lines.join("\n"));
    },
};
