import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import { viewOrder } from "#abilities/main";
import { OrderStatus } from "#enums/order_status";
import CartItem from "#models/cart_item";
import Order from "#models/order";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";
import { numericParam } from "#services/account/shopper";
import { availabilityFor } from "#services/cart_line_availability";
import { buildCartView, resolveCustomerContext } from "#services/cart_view_builder";
import { listedOrders } from "#services/orders/listed_orders";
import { withTenantTransaction } from "#services/tenant_context";
import CartTransformer from "#transformers/cart_transformer";

const reorderValidator = vine.compile(vine.object({ order_id: vine.number().withoutDecimals().positive() }));

export type ReorderSkipReason = "unavailable" | "out_of_stock" | "no_price";

/**
 * `POST /api/v1/cart/reorder` — "buy again": copies every still-purchasable line of one of the
 * shopper's past orders into their cart at today's price, capped by what is in stock. Lines that
 * can't be bought any more are reported back (`skipped`) instead of failing the whole request.
 */
export default class ReorderController {
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(reorderValidator);
        const orderId = numericParam(payload.order_id, "Order not found");
        const order = await Order.query()
            .apply(listedOrders)
            .where("id", orderId)
            .whereNot("status", OrderStatus.Draft)
            .whereNull("deleted_at")
            .preload("lineItems", (q) => q.orderBy("id", "asc"))
            .firstOrFail();
        await ctx.bouncer.authorize(viewOrder, order);

        const added: number[] = [];
        const skipped: Array<{ order_line_item_id: number; name: string | null; reason: ReorderSkipReason }> = [];
        const cart = ctx.cart;

        for (const line of order.lineItems) {
            const skip = (reason: ReorderSkipReason) =>
                skipped.push({ order_line_item_id: Number(line.id), name: line.nameSnapshot, reason });
            if (!line.productId) {
                skip("unavailable");
                continue;
            }
            const product = await Product.query()
                .where("id", Number(line.productId))
                .whereNull("deleted_at")
                .where("status", "publish")
                .first();
            const variation =
                line.variationId === null
                    ? null
                    : await ProductVariation.query()
                          .where("id", Number(line.variationId))
                          .where("product_id", Number(line.productId))
                          .whereNull("deleted_at")
                          .first();
            if (!product || (line.variationId !== null && !variation) || (product.type === "variable" && !variation)) {
                skip("unavailable");
                continue;
            }
            const availability = await availabilityFor(product, variation);
            if (availability.currentPrice === null) {
                skip("no_price");
                continue;
            }
            if (!availability.purchasable || availability.stockStatus === "out_of_stock") {
                skip("out_of_stock");
                continue;
            }

            await withTenantTransaction(async (trx) => {
                await trx.from("carts").where("id", Number(cart.id)).forUpdate().first();
                const existing = await CartItem.query({ client: trx })
                    .where("cart_id", Number(cart.id))
                    .where("product_id", Number(product.id))
                    .where((q) => {
                        if (variation === null) q.whereNull("variation_id");
                        else q.where("variation_id", Number(variation.id));
                    })
                    .forUpdate()
                    .first();
                const cap = (wanted: number) => {
                    const max = product.soldIndividually ? 1 : availability.maxQuantity;
                    return max === null ? wanted : Math.min(wanted, max);
                };
                if (existing) {
                    existing.useTransaction(trx);
                    existing.quantity = Math.max(existing.quantity, cap(existing.quantity + line.quantity));
                    await existing.save();
                    return;
                }
                await CartItem.create(
                    {
                        cartId: cart.id,
                        productId: product.id,
                        variationId: variation === null ? null : variation.id,
                        quantity: Math.max(1, cap(line.quantity)),
                        priceSnapshot: availability.currentPrice!,
                        attributesSnapshot: {},
                    },
                    { client: trx },
                );
            });
            added.push(Number(line.id));
        }

        const customer = await resolveCustomerContext(ctx);
        const view = await buildCartView(cart, ctx.i18n.locale, customer);
        return { data: new CartTransformer(view).toObject(), reorder: { added, skipped } };
    }
}
