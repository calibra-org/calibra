import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import Order from "#models/order";
import OrderLineItem from "#models/order_line_item";
import { createTaxableProduct } from "#tests/helpers/cart";
import { nextTestNumber } from "#tests/helpers/orders";
import { resetWithPhase07 } from "#tests/helpers/refunds";

/**
 * The coupons reports count shop coupons only (`docs/invoices.md` §4.3, §10): a sales invoice's
 * document discount is an `order_coupon_lines` row with `kind = 'manual'`, which stays in the order's
 * `discount_total` (sales stats) but is left out of the coupon usage window, the coupons table and
 * the orders table's coupon codes.
 */

/** Wide window that brackets "now" so freshly-created orders land inside it. */
function window() {
    return {
        date_from: DateTime.utc().minus({ days: 7 }).toISODate()!,
        date_to: DateTime.utc().plus({ days: 1 }).toISO()!,
    };
}

/** A counted (processing) order of 100,000 with `discount` off, and one discount line of the given kind. */
async function discountedOrder(productId: number, kind: "coupon" | "manual", code: string, discount: number): Promise<Order> {
    const order = await Order.create({
        orderNumber: await nextTestNumber("order"),
        status: OrderStatus.Processing,
        customerId: null,
        currency: "IRR",
        currencyDisplay: "IRT",
        pricesIncludeTax: true,
        createdVia: kind === "manual" ? "sales_invoice" : "checkout",
        itemsTotal: 100_000,
        taxTotal: 0,
        shippingTotal: 0,
        shippingTaxTotal: 0,
        discountTotal: discount,
        grandTotal: 100_000 - discount,
    });
    await OrderLineItem.create({
        orderId: order.id,
        productId,
        variationId: null,
        nameSnapshot: "Test product",
        skuSnapshot: "SKU",
        quantity: 1,
        priceSnapshot: 100_000,
        subtotal: 100_000,
        subtotalTax: 0,
        total: 100_000,
        totalTax: 0,
        taxClassIdSnapshot: null,
        attributesSnapshot: {},
    });
    await db.table("order_coupon_lines").insert({
        order_id: Number(order.id),
        coupon_id: null,
        kind,
        code_snapshot: code,
        label: kind === "manual" ? code : null,
        discount,
        discount_tax: 0,
    });
    return order;
}

test.group("Coupons reports leave out sales invoice discounts", (group) => {
    group.each.setup(async () => {
        await resetWithPhase07();
        await cache.clear();
    });

    test("coupons-stats counts coupon lines only; sales-stats keeps every discount", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 100_000 });
        await discountedOrder(Number(product.id), "coupon", "SAVE20", 20_000);
        await discountedOrder(Number(product.id), "manual", "تخفیف فاکتور", 10_000);

        const coupons = await client.get("/api/v1/admin/reports/coupons-stats").qs(window()).loginAs(admin);
        coupons.assertStatus(200);
        coupons.assertAgainstApiSpec();
        const totals = (coupons.body() as { totals: { discounted_orders: number; amount: number } }).totals;
        assert.equal(totals.discounted_orders, 1);
        assert.equal(totals.amount, 20_000);

        const sales = await client.get("/api/v1/admin/reports/sales-stats").qs(window()).loginAs(admin);
        sales.assertStatus(200);
        assert.equal((sales.body() as { totals: { coupons: number } }).totals.coupons, 30_000, "discount_total keeps both");
    });

    test("the coupons table has no row for a document discount", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 100_000 });
        await discountedOrder(Number(product.id), "coupon", "WELCOME", 15_000);
        await discountedOrder(Number(product.id), "manual", "تخفیف فاکتور", 10_000);

        const response = await client.get("/api/v1/admin/reports/coupons").qs(window()).loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const codes = (response.body() as { data: { code: string; amount: number }[] }).data.map((row) => row.code);
        assert.deepEqual(codes, ["WELCOME"]);
    });

    test("the orders table lists coupon codes only", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 100_000 });
        const withCoupon = await discountedOrder(Number(product.id), "coupon", "SAVE20", 20_000);
        const fromInvoice = await discountedOrder(Number(product.id), "manual", "تخفیف فاکتور", 10_000);

        const response = await client.get("/api/v1/admin/reports/orders").qs(window()).loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = (response.body() as { data: { order_id: number; coupons: string[] }[] }).data;
        assert.deepEqual(rows.find((row) => row.order_id === Number(withCoupon.id))?.coupons, ["SAVE20"]);
        assert.deepEqual(rows.find((row) => row.order_id === Number(fromInvoice.id))?.coupons, []);
    });
});
