import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { idInput } from "../catalog/shared";
import { conventionsOf, num, ok, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ToolDefinition } from "../types";

import { COUPONS_PATH, couponLine, couponOf, couponOutput, type CouponOut } from "./coupons";
import type { Row } from "./shared";

/**
 * `coupons_search` (`docs/mcp.md` §5.6): coupons by code or description and status, an exact code
 * check (is it taken, and what to use instead), or one coupon's redemptions (orders, discount and
 * the buyer's name; the shopper's email is masked by the API).
 */

const STATUSES = ["active", "scheduled", "expired", "disabled"] as const;

const input = z
    .object({
        query: z.string().trim().min(1).max(120).optional().describe("Part of a code or description (کد تخفیف)."),
        status: z.enum(STATUSES).optional(),
        code: z
            .string()
            .trim()
            .min(2)
            .max(64)
            .optional()
            .describe("Exact code check: answers whether it exists (and a free alternative) instead of a list."),
        redemptions_of: idInput.optional().describe("A coupon id: list its redemptions (orders that used it) instead."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const redemption = z.object({
    order: z.object({ id: z.number(), number: z.string().nullable() }),
    customer: z.object({ id: z.number().nullable(), name: z.string() }),
    discount: moneyOutput.nullable(),
    order_total: moneyOutput.nullable(),
    redeemed_at: dateOutput.nullable(),
});

const output = z.object({
    items: z.array(couponOutput).optional(),
    total: z.number().optional(),
    next_cursor: z.string().nullable().optional(),
    exists: z.boolean().optional(),
    coupon: couponOutput.nullable().optional(),
    suggestion: z.string().nullable().optional(),
    redemptions: z.array(redemption).optional(),
    admin_url: z.string(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});
type Output = z.infer<typeof output>;

export const couponsSearch: ToolDefinition<typeof input, typeof output> = {
    name: "coupons_search",
    title: "Search coupons",
    description:
        "Find coupons / کد تخفیف by code or description and status (active, scheduled, expired, disabled); check whether an exact code exists; or list one coupon's redemptions. Paginated with next_cursor.",
    toolset: "marketing",
    access: "read",
    capability: "marketing.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.coupons.index", "admin.coupons.codeCheck", "admin.coupons.redemptions"],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const listUrl = ctx.adminUrl(adminPath("coupons"));

        if (args.code !== undefined) {
            const code = args.code.toUpperCase();
            const check = await ctx.api.request<{ data?: Row }>({
                route: "admin.coupons.codeCheck",
                method: "GET",
                path: `${COUPONS_PATH}/code-check`,
                query: { code },
            });
            const answer = check.data?.data ?? {};
            const exists = answer.available === false && text(answer.reason) === null;
            let coupon: CouponOut | null = null;
            if (exists) {
                const found = await ctx.api.request({
                    route: "admin.coupons.index",
                    method: "GET",
                    path: COUPONS_PATH,
                    query: { q: code, tab: "any", limit: 20 },
                });
                const row = readPage<Row>(found.data).rows.find((entry) => text(entry.code)?.toUpperCase() === code);
                coupon = row === undefined ? null : couponOf(row, ctx, context);
            }
            const suggestion = text(answer.suggestion);
            const out: Output = { exists, coupon, suggestion, admin_url: coupon?.admin_url ?? listUrl };
            return ok(
                out,
                exists
                    ? `Code ${code} exists${coupon === null ? "" : `:\n${couponLine(coupon)}`}${suggestion === null ? "" : `\nFree alternative: ${suggestion}`}`
                    : `Code ${code} is free to use.`,
            );
        }

        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);

        if (args.redemptions_of !== undefined) {
            const response = await ctx.api.request({
                route: "admin.coupons.redemptions",
                method: "GET",
                path: `${COUPONS_PATH}/${args.redemptions_of}/redemptions`,
                query: { page: page.page, limit: page.limit },
            });
            const list = readPage<Row>(response.data);
            const redemptions = list.rows.map((row) => ({
                order: { id: num(row.order_id) ?? 0, number: text(row.order_number) },
                customer: { id: num(row.customer_id), name: text(row.customer_name) ?? "مهمان" },
                discount: maybeMoneyOut(num(row.discount_minor), context.money),
                order_total: maybeMoneyOut(num(row.order_total_minor), context.money),
                redeemed_at: maybeDateOut(text(row.redeemed_at), context.timezone),
            }));
            const out: Output = {
                redemptions,
                total: list.meta.total,
                next_cursor: nextCursor(page.page, page.limit, list.meta.lastPage, filters),
                admin_url: ctx.adminUrl(adminPath("coupon", { id: args.redemptions_of })),
            };
            const lines = redemptions
                .slice(0, 12)
                .map(
                    (entry) =>
                        `- order ${entry.order.number ?? entry.order.id}: ${entry.customer.name}, −${entry.discount?.display ?? "?"}`,
                );
            return ok(out, [`${list.meta.total} redemption(s) of coupon ${args.redemptions_of}.`, ...lines].join("\n"));
        }

        const response = await ctx.api.request({
            route: "admin.coupons.index",
            method: "GET",
            path: COUPONS_PATH,
            query: { q: args.query, tab: args.status, page: page.page, limit: page.limit },
        });
        const list = readPage<Row>(response.data);
        const items = list.rows.map((row) => couponOf(row, ctx, context));
        const next = nextCursor(page.page, page.limit, list.meta.lastPage, filters);
        const build = (kept: readonly CouponOut[]): Output => ({
            items: [...kept],
            total: list.meta.total,
            next_cursor: next,
            admin_url: listUrl,
        });
        const fitted = fitItems(items, build);
        const out = fitted.truncated ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT } : build(fitted.kept);
        return ok(
            out,
            items.length === 0
                ? "No coupons match."
                : [`${items.length} of ${list.meta.total} coupon(s).`, ...fitted.kept.slice(0, 15).map(couponLine)].join("\n"),
        );
    },
};
