import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import Product from "#models/product";
import { currentTrx } from "#services/tenant_context";

/** Order statuses whose lines count as sold (the reports' `COUNTED_SQL`): money in, or refunded later. */
const COUNTED_STATUSES = ["processing", "completed", "refunded"];

const performanceValidator = vine.compile(
    vine.object({
        days: vine.number().withoutDecimals().min(1).max(365).optional(),
    }),
);

/**
 * `GET admin/products/:id/performance?days=30`: the product page's «فروش ۳۰ روز» stat
 * (`docs/detail-pages.md` §2.2 (1), §5.2). Units, revenue (line totals, minor units) and distinct
 * orders over the last `days` days, with the product's variations rolled up (their lines carry the
 * parent's `product_id`). The same counting rule as the products report.
 */
export default class AdminProductPerformanceController {
    async show(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        const product = Number.isFinite(id) ? await Product.query().where("id", id).first() : null;
        if (!product) throw new Exception("Product not found", { status: 404, code: "E_NOT_FOUND" });
        const { days = 30 } = await ctx.request.validateUsing(performanceValidator);

        const result = await currentTrx().rawQuery<{
            rows: { units: string | number | null; revenue: string | number | null; orders: string | number | null }[];
        }>(
            // oxlint-disable-next-line raayti/orders-listed-scope -- counts processing, completed and refunded orders only, which are always paid
            `SELECT
                COALESCE(SUM(li.quantity), 0) AS units,
                COALESCE(SUM(li.total), 0) AS revenue,
                COUNT(DISTINCT li.order_id) AS orders
             FROM order_line_items li
             INNER JOIN orders o ON o.id = li.order_id
             WHERE li.product_id = ?
               AND o.deleted_at IS NULL
               AND o.status::text = ANY (?::text[])
               AND o.created_at >= now() - make_interval(days => ?)`,
            [id, COUNTED_STATUSES, days],
        );
        const row = result.rows[0];
        ctx.response.header("cache-control", "private, max-age=60");
        return {
            data: {
                days,
                units: Number(row?.units ?? 0),
                revenue_minor: Number(row?.revenue ?? 0),
                orders: Number(row?.orders ?? 0),
            },
        };
    }
}
