import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import RecentlyViewedProduct from "#models/recently_viewed_product";
import { productCards, requireCustomer } from "#services/shopper_context";
import { currentTrx } from "#services/tenant_context";
import { accountRecentlyViewedView } from "#table_views/account/recently_viewed";
import RecentlyViewedTransformer from "#transformers/recently_viewed_transformer";

/** How many recent views the API keeps per customer (older ones are pruned on every write). */
export const RECENTLY_VIEWED_LIMIT = 50;

const recordValidator = vine.compile(
    vine.object({
        items: vine
            .array(
                vine.object({
                    product_id: vine.number().positive(),
                    viewed_at: vine.date({ formats: { utc: true } }).optional(),
                }),
            )
            .minLength(1)
            .maxLength(RECENTLY_VIEWED_LIMIT),
    }),
);
const listValidator = accountRecentlyViewedView.compileStrict({ defaultLimit: 20, maxLimit: RECENTLY_VIEWED_LIMIT });

/**
 * `/api/v1/account/recently-viewed` — the signed-in shopper's product views. The storefront records
 * a view on every product page (guests keep theirs in the browser and send them here in one batch
 * after sign-in). One row per (customer, product), bumped to the latest view; only the newest
 * {@link RECENTLY_VIEWED_LIMIT} are kept. Unknown or unpublished products are skipped silently, so a
 * stale browser list never fails the merge.
 */
export default class RecentlyViewedController {
    /** `GET` — newest first, each with its live product card (TableView). */
    async index(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const parsed = await listValidator.validate(ctx.request.qs());
        const builder = RecentlyViewedProduct.query()
            .where("customer_id", Number(customer.id))
            .whereIn("product_id", (sub) => sub.from("products").select("id").where("status", "publish").whereNull("deleted_at"));
        const { data: rows, meta } = await accountRecentlyViewedView.run<RecentlyViewedProduct>(builder, parsed);
        const cards = await productCards(
            rows.map((row) => Number(row.productId)),
            ctx.i18n.locale,
        );
        return {
            data: rows
                .filter((row) => cards.has(Number(row.productId)))
                .map((row) => new RecentlyViewedTransformer({ row, product: cards.get(Number(row.productId))! }).toObject()),
            meta,
        };
    }

    /** `POST` — record one view or merge a batch (a later `viewed_at` wins), then prune to the limit. */
    async store(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const { items } = await ctx.request.validateUsing(recordValidator);
        const now = DateTime.utc();
        const latest = new Map<number, DateTime>();
        for (const item of items) {
            const viewedAt = item.viewed_at ? DateTime.fromJSDate(item.viewed_at).toUTC() : now;
            const capped = viewedAt > now ? now : viewedAt;
            const current = latest.get(item.product_id);
            if (!current || capped > current) latest.set(item.product_id, capped);
        }
        const trx = currentTrx();
        const known = (await trx
            .from("products")
            .whereIn("id", [...latest.keys()])
            .where("status", "publish")
            .whereNull("deleted_at")
            .select("id")) as Array<{ id: number | string }>;
        const rows = known.map((row) => ({
            tenant_id: Number(customer.tenantId),
            customer_id: Number(customer.id),
            product_id: Number(row.id),
            viewed_at: latest.get(Number(row.id))!.toSQL(),
        }));
        if (rows.length > 0) {
            await trx
                .table("recently_viewed_products")
                .insert(rows)
                .onConflict(["customer_id", "product_id"])
                .merge({ viewed_at: trx.raw("GREATEST(recently_viewed_products.viewed_at, excluded.viewed_at)") });
            await trx.rawQuery(
                `DELETE FROM recently_viewed_products WHERE customer_id = ? AND id NOT IN (
                    SELECT id FROM recently_viewed_products WHERE customer_id = ? ORDER BY viewed_at DESC, id DESC LIMIT ?
                )`,
                [Number(customer.id), Number(customer.id), RECENTLY_VIEWED_LIMIT],
            );
        }
        return ctx.response.noContent();
    }

    /** `DELETE` — clear the whole history. */
    async clear(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        await RecentlyViewedProduct.query().where("customer_id", Number(customer.id)).delete();
        return ctx.response.noContent();
    }

    /** `DELETE /:product_id` — forget one product. */
    async destroy(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        await RecentlyViewedProduct.query()
            .where("customer_id", Number(customer.id))
            .where("product_id", Number(ctx.params.product_id) || 0)
            .delete();
        return ctx.response.noContent();
    }
}
