import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import { CouponFactory } from "#factories/coupon_factory";
import { UserFactory } from "#factories/user_factory";
import AdminAuditLog from "#models/admin_audit_log";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderStatusHistory from "#models/order_status_history";
import PaymentGateway from "#models/payment_gateway";
import type Product from "#models/product";
import { createTaxableProduct } from "#tests/helpers/cart";
import { checkoutWithMock, resetWithMockGateway } from "#tests/helpers/mock_psp";
import { iranRegionId } from "#tests/helpers/orders";

/**
 * The API additions behind the admin record pages (`apps/admin/docs/detail-pages.md` §3.6, §5.2):
 * the coupon page's stats and redemption rows, the order page's state rules (COD ships before it is
 * paid, the guarded status edges, the item-edit guard, mark-paid's reference), the customer card's
 * counts, and the product page's 30-day sales.
 */

async function adminUser() {
    const admin = await UserFactory.apply("admin").create();
    await Customer.create({
        userId: admin.id,
        firstName: "Admin",
        lastName: "User",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return admin;
}

function cartToken(response: { cookie(name: string): { value: unknown } | undefined }): string {
    const cookie = response.cookie("cart_token");
    if (!cookie || typeof cookie.value !== "string") throw new Error("expected cart_token");
    return cookie.value;
}

/** A cash-on-delivery checkout with a coupon applied; returns the placed order. */
// oxlint-disable-next-line typescript/no-explicit-any -- Japa's ApiClient type is not exported in a form the helpers share
async function checkoutWithCoupon(client: any, product: Product, code: string): Promise<Order> {
    const regionId = await iranRegionId();
    const gateway = await PaymentGateway.findByOrFail("code", "cod");
    const seeded = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 2 });
    const token = cartToken(seeded);
    await client.post("/api/v1/cart/coupons").cookie("cart_token", token).json({ code });
    await client
        .post("/api/v1/cart/customer")
        .cookie("cart_token", token)
        .json({ country: "IR", region_id: regionId, postcode: "1234567890" });
    await client
        .put("/api/v1/checkout")
        .cookie("cart_token", token)
        .json({
            billing_address: {
                first_name: "Sara",
                last_name: "Tehrani",
                address_line_1: "Vali-Asr 1",
                city: "Tehran",
                country: "IR",
                region_id: regionId,
                postcode: "1234567890",
                phone: "+989121234567",
                email: "buyer@example.test",
            },
            payment_gateway_id: Number(gateway.id),
        });
    const submit = await client
        .post("/api/v1/checkout/submit")
        .cookie("cart_token", token)
        .header("Idempotency-Key", `detail-${code}`);
    submit.assertStatus(200);
    return Order.findOrFail(submit.body().data.id);
}

async function codOrder(client: Parameters<typeof checkoutWithMock>[0]): Promise<Order> {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const submit = await checkoutWithMock(client, product, { gatewayCode: "cod" });
    return Order.findByOrFail("order_key", submit.body.data.order_key);
}

test.group("Detail pages API: coupons", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
        await db.rawQuery("TRUNCATE TABLE coupons, coupon_redemptions RESTART IDENTITY CASCADE");
    });

    test("show carries the stats strip; redemptions carry the order number, total and discount", async ({ client, assert }) => {
        const admin = await adminUser();
        const coupon = await CouponFactory.merge({ code: "DETAIL10", amountPercent: "10.00" }).create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await checkoutWithCoupon(client, product, "DETAIL10");

        const fresh = await client.get(`/api/v1/admin/coupons/${coupon.id}`).loginAs(admin);
        fresh.assertStatus(200);
        fresh.assertAgainstApiSpec();
        const data = fresh.body().data;
        assert.equal(data.redemptions_count, 1);
        assert.equal(data.recent_redemptions_7d, 1);
        assert.isString(data.last_redeemed_at);
        assert.isAbove(data.discount_total_minor, 0);
        assert.equal(
            data.revenue_minor,
            Number(order.grandTotal),
            "a placed order counts until it is cancelled, failed or refunded",
        );

        const rows = await client.get(`/api/v1/admin/coupons/${coupon.id}/redemptions?limit=10`).loginAs(admin);
        rows.assertStatus(200);
        rows.assertAgainstApiSpec();
        const [row] = rows.body().data;
        assert.equal(row.order_id, Number(order.id));
        assert.equal(row.order_number, Number(order.orderNumber));
        assert.equal(row.order_total_minor, Number(order.grandTotal));
        assert.equal(row.discount_minor, data.discount_total_minor);
        assert.equal(row.email_snapshot, "buyer@example.test");
    });

    test("a coupon with no redemptions answers zeros and no last use", async ({ client, assert }) => {
        const admin = await adminUser();
        const coupon = await CouponFactory.merge({ code: "UNUSED" }).create();
        const res = await client.get(`/api/v1/admin/coupons/${coupon.id}`).loginAs(admin);
        res.assertStatus(200);
        assert.equal(res.body().data.redemptions_count, 0);
        assert.equal(res.body().data.discount_total_minor, 0);
        assert.isNull(res.body().data.last_redeemed_at);
    });
});

test.group("Detail pages API: orders", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("COD ships before it is paid: shipping keeps on_hold, mark-paid then completes it", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);
        assert.equal(order.status, OrderStatus.OnHold);

        const shipped = await client
            .post(`/api/v1/admin/orders/${order.id}/mark-shipped`)
            .loginAs(admin)
            .json({ tracking_number: "TPX-123", carrier: "tipax" });
        shipped.assertStatus(200);
        assert.equal(shipped.body().data.status, "on_hold");
        assert.equal(shipped.body().data.payment_status, "awaiting_collection");
        await order.refresh();
        assert.equal((order.attributes as { shipping: { tracking_number: string } }).shipping.tracking_number, "TPX-123");

        const paid = await client
            .post(`/api/v1/admin/orders/${order.id}/mark-paid`)
            .loginAs(admin)
            .json({ reference: "BANK-42", paid_at: "2026-12-01T10:00:00Z" });
        paid.assertStatus(200);
        paid.assertAgainstApiSpec();
        assert.equal(paid.body().data.status, "completed");
        assert.equal(paid.body().data.payment_status, "paid");

        const steps = await OrderStatusHistory.query().where("order_id", Number(order.id)).orderBy("id", "asc");
        assert.deepEqual(
            steps.slice(-2).map((row) => [row.fromStatus, row.toStatus]),
            [
                ["on_hold", "processing"],
                ["processing", "completed"],
            ],
        );
        await order.refresh();
        assert.equal((order.attributes as { manual_payment: { reference: string } }).manual_payment.reference, "BANK-42");
        const audit = await AdminAuditLog.query().where("action", "order.payment_received").orderBy("id", "desc").firstOrFail();
        assert.equal((audit.payload as { reference: string }).reference, "BANK-42");
    });

    test("mark-paid without a shipment stops at processing", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);
        const paid = await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        paid.assertStatus(200);
        assert.equal(paid.body().data.status, "processing");
    });

    test("the status endpoint refuses the edges the named actions own", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);

        const processing = await client
            .post(`/api/v1/admin/orders/${order.id}/status`)
            .loginAs(admin)
            .json({ to_status: "processing" });
        processing.assertStatus(422);
        assert.equal(processing.body().errors[0].code, "E_ORDER_USE_MARK_PAID");

        const refunded = await client
            .post(`/api/v1/admin/orders/${order.id}/status`)
            .loginAs(admin)
            .json({ to_status: "refunded" });
        refunded.assertStatus(422);
        assert.equal(refunded.body().errors[0].code, "E_ORDER_USE_REFUND");

        await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        const cancel = await client
            .post(`/api/v1/admin/orders/${order.id}/status`)
            .loginAs(admin)
            .json({ to_status: "cancelled" });
        cancel.assertStatus(422);
        assert.equal(cancel.body().errors[0].code, "E_ORDER_REFUND_FIRST");

        const unpaid = await codOrder(client);
        const pureCancel = await client
            .post(`/api/v1/admin/orders/${unpaid.id}/status`)
            .loginAs(admin)
            .json({ to_status: "cancelled" });
        pureCancel.assertStatus(200);
        assert.equal(pureCancel.body().data.status, "cancelled");
    });

    test("items cannot be edited once the order is paid", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);
        const extra = await createTaxableProduct({ regularPrice: 500_000 });

        const before = await client
            .post(`/api/v1/admin/orders/${order.id}/line-items`)
            .loginAs(admin)
            .json({ product_id: Number(extra.id), quantity: 1 });
        before.assertStatus(201);

        await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        const after = await client
            .post(`/api/v1/admin/orders/${order.id}/line-items`)
            .loginAs(admin)
            .json({ product_id: Number(extra.id), quantity: 1 });
        after.assertStatus(422);
        assert.equal(after.body().errors[0].code, "E_ORDER_NOT_EDITABLE");
    });

    test("customer stats count placed orders, paid totals and the first order", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);
        await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);

        const res = await client.get(`/api/v1/admin/orders/${order.id}/customer-stats`).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        if (order.customerId === null) {
            assert.equal(data.orders_count, 0);
            assert.isNull(data.first_order_at);
            return;
        }
        assert.equal(data.orders_count, 1);
        assert.equal(data.paid_total_minor, Number(order.grandTotal));
        assert.isString(data.first_order_at);
        assert.equal(data.lifetime_order_count, 1);
    });

    test("line items expose variant_label (null for a simple product)", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);
        const res = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.property(res.body().data.line_items[0], "variant_label");
        assert.isNull(res.body().data.line_items[0].variant_label);
    });
});

test.group("Detail pages API: product performance", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("counts paid orders in the window, not unpaid ones", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product, { gatewayCode: "cod", quantity: 3 });
        const order = await Order.findByOrFail("order_key", submit.body.data.order_key);

        const unpaid = await client.get(`/api/v1/admin/products/${product.id}/performance`).loginAs(admin);
        unpaid.assertStatus(200);
        unpaid.assertAgainstApiSpec();
        assert.deepEqual(unpaid.body().data, { days: 30, units: 0, revenue_minor: 0, orders: 0 });

        await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        const paid = await client.get(`/api/v1/admin/products/${product.id}/performance?days=7`).loginAs(admin);
        paid.assertStatus(200);
        assert.equal(paid.body().data.days, 7);
        assert.equal(paid.body().data.units, 3);
        assert.equal(paid.body().data.orders, 1);
        assert.isAbove(paid.body().data.revenue_minor, 0);
    });

    test("401 without a session and 403 for a shopper", async ({ client }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000 });
        const anonymous = await client.get(`/api/v1/admin/products/${product.id}/performance`);
        anonymous.assertStatus(401);
        const shopper = await UserFactory.create();
        const forbidden = await client.get(`/api/v1/admin/products/${product.id}/performance`).loginAs(shopper);
        forbidden.assertStatus(403);
    });

    test("404 for a missing product and 422 for a bad window", async ({ client }) => {
        const admin = await adminUser();
        const missing = await client.get("/api/v1/admin/products/999999/performance").loginAs(admin);
        missing.assertStatus(404);
        const product = await createTaxableProduct({ regularPrice: 1_000 });
        const bad = await client.get(`/api/v1/admin/products/${product.id}/performance?days=0`).loginAs(admin);
        bad.assertStatus(422);
    });
});
