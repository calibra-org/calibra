import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { CouponFactory } from "#database/factories/coupon_factory";
import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import Region from "#models/region";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";

/**
 * Functional coverage for the admin Orders surface added alongside the new Orders workbench:
 * `GET /counts`, `POST /:id/mark-shipped`, `POST /:id/resend-confirmation`, and the extended
 * list response (`item_count`, `coupon_codes`, `risk_flags`, `customer_name`, `payment_method_title`).
 * Every happy path asserts against the bundled OpenAPI spec so schema drift fails the suite.
 */

async function adminUser() {
    const admin = await UserFactory.apply("owner").create();
    await Customer.create({
        userId: admin.id,
        firstName: "Admin",
        lastName: "User",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return admin;
}

async function buyer() {
    const user = await UserFactory.create();
    const customer = await Customer.create({
        userId: user.id,
        firstName: "Buyer",
        lastName: "Person",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return { user, customer };
}

test.group("GET /api/v1/admin/orders/counts", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("returns grouped status counts including a trashed bucket", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const a = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const b = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 2, price: 1_000_000 });
        const trashed = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });

        await client.post(`/api/v1/admin/orders/${a.id}/status`).loginAs(admin).json({ to_status: "pending" });
        await client.post(`/api/v1/admin/orders/${b.id}/status`).loginAs(admin).json({ to_status: "pending" });
        await client.delete(`/api/v1/admin/orders/${trashed.id}`).loginAs(admin);

        const res = await client.get("/api/v1/admin/orders/counts").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data as Record<string, number>;
        assert.equal(data.all, 2, "two live orders");
        assert.equal(data.draft, 0);
        assert.equal(data.pending, 2);
        assert.equal(data.trashed, 1);
        assert.equal(data.completed, 0);
        assert.equal(data.refunded, 0);
    });

    test("counts only one customer's orders when scoped by customer_id", async ({ client, assert }) => {
        const admin = await adminUser();
        const { customer } = await buyer();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const mine = await makeDraftOrder({
            customerId: Number(customer.id),
            productId: Number(product.id),
            quantity: 1,
            price: 1_000_000,
        });
        await makeDraftOrder({ customerId: Number(customer.id), productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await client.post(`/api/v1/admin/orders/${mine.id}/status`).loginAs(admin).json({ to_status: "pending" });

        const res = await client
            .get("/api/v1/admin/orders/counts")
            .qs({ "filter[]": [`customer_id:eq:${customer.id}`, "status:eq:pending"] })
            .loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data as Record<string, number>;
        assert.equal(data.all, 2, "the status filter is ignored; the customer scope is not");
        assert.equal(data.pending, 1);
        assert.equal(data.draft, 1);
        assert.equal(data.trashed, 0);
    });

    test("scopes the list and the counts to the orders that used one coupon", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const coupon = await CouponFactory.apply("percent").create();
        const other = await CouponFactory.apply("fixedCart").create();
        const used = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const usedTwice = await makeDraftOrder({
            customerId: null,
            productId: Number(product.id),
            quantity: 1,
            price: 1_000_000,
        });
        const otherOrder = await makeDraftOrder({
            customerId: null,
            productId: Number(product.id),
            quantity: 1,
            price: 1_000_000,
        });
        await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const line = (orderId: number, couponId: number, code: string) => ({
            order_id: orderId,
            coupon_id: couponId,
            code_snapshot: code,
            discount: 1_000,
            discount_tax: 0,
        });
        await db
            .table("order_coupon_lines")
            .multiInsert([
                line(Number(used.id), Number(coupon.id), coupon.code),
                line(Number(usedTwice.id), Number(coupon.id), coupon.code),
                line(Number(usedTwice.id), Number(other.id), other.code),
                line(Number(otherOrder.id), Number(other.id), other.code),
            ]);

        const scope = { "filter[]": [`coupon_id:in:${coupon.id}`] };
        const list = await client.get("/api/v1/admin/orders").qs(scope).loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const ids = (list.body().data as { id: number }[]).map((row) => Number(row.id)).sort((a, b) => a - b);
        assert.deepEqual(
            ids,
            [Number(used.id), Number(usedTwice.id)].sort((a, b) => a - b),
            "one row per order, no join fan-out",
        );
        assert.equal(list.body().meta.total, 2);

        const counts = await client.get("/api/v1/admin/orders/counts").qs(scope).loginAs(admin);
        counts.assertStatus(200);
        counts.assertAgainstApiSpec();
        assert.equal((counts.body().data as Record<string, number>).all, 2);
    });

    test("rejects a filter on a field the list does not declare", async ({ client }) => {
        const admin = await adminUser();
        const res = await client
            .get("/api/v1/admin/orders/counts")
            .qs({ "filter[]": ["secret:eq:1"] })
            .loginAs(admin);
        res.assertStatus(422);
    });

    test("requires admin role", async ({ client }) => {
        const { user } = await buyer();
        const res = await client.get("/api/v1/admin/orders/counts").loginAs(user);
        res.assertStatus(401);
    });

    test("requires authentication", async ({ client }) => {
        const res = await client.get("/api/v1/admin/orders/counts");
        res.assertStatus(401);
    });
});

test.group("POST /api/v1/admin/orders/:id/mark-shipped", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("transitions processing → completed, persists tracking metadata, idempotent re-runs", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await client.post(`/api/v1/admin/orders/${order.id}/status`).loginAs(admin).json({ to_status: "pending" });
        /** Paid as a PSP verify would stamp it: the status endpoint moves only paid orders to processing. */
        await order.refresh();
        order.datePaidAt = DateTime.utc();
        await order.save();
        await client.post(`/api/v1/admin/orders/${order.id}/status`).loginAs(admin).json({ to_status: "processing" });

        const res = await client
            .post(`/api/v1/admin/orders/${order.id}/mark-shipped`)
            .loginAs(admin)
            .json({ tracking_number: "AB123", carrier: "post" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body().data;
        assert.equal(body.status, "completed");
        assert.equal(body.shipping_info.tracking_number, "AB123");
        assert.equal(body.shipping_info.carrier, "post");
        assert.isNotNull(body.shipping_info.shipped_at);

        /** Second call updates tracking without re-transitioning. */
        const reshipped = await client
            .post(`/api/v1/admin/orders/${order.id}/mark-shipped`)
            .loginAs(admin)
            .json({ tracking_number: "AB123-UPDATED" });
        reshipped.assertStatus(200);
        reshipped.assertAgainstApiSpec();
        assert.equal(reshipped.body().data.status, "completed");
        assert.equal(reshipped.body().data.shipping_info.tracking_number, "AB123-UPDATED");
    });

    test("rejects shipping from non-processing status", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        /** Draft → markShipped — state machine refuses the implicit completed transition. */
        const res = await client.post(`/api/v1/admin/orders/${order.id}/mark-shipped`).loginAs(admin).json({});
        res.assertStatus(200);
        const fresh = await Order.findOrFail(Number(order.id));
        assert.equal(fresh.status, OrderStatus.Draft, "no transition performed");
    });

    test("requires admin role", async ({ client }) => {
        const { user } = await buyer();
        const res = await client.post("/api/v1/admin/orders/1/mark-shipped").loginAs(user).json({});
        res.assertStatus(401);
    });
});

test.group("POST /api/v1/admin/orders/:id/resend-confirmation", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("returns 202 with a queued envelope", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const order = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });
        const res = await client.post(`/api/v1/admin/orders/${order.id}/resend-confirmation`).loginAs(admin);
        res.assertStatus(202);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.queued, true);
        assert.equal(res.body().data.order_id, Number(order.id));
    });

    test("requires admin role", async ({ client }) => {
        const { user } = await buyer();
        const res = await client.post("/api/v1/admin/orders/1/resend-confirmation").loginAs(user);
        res.assertStatus(401);
    });
});

test.group("GET /api/v1/admin/orders (filters)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("filter[]=payment_method_code_snapshot:in:... trims the result set", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        /** All draft orders default to `payment_method_code_snapshot='cod'` via the helper. */
        const orderA = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });
        const orderB = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });

        /** Manually flip B's payment snapshot so the filter has something to discriminate against. */
        const Order = (await import("#models/order")).default;
        const b = await Order.findOrFail(Number(orderB.id));
        b.paymentMethodCodeSnapshot = "zarinpal";
        await b.save();

        const codOnly = await client
            .get("/api/v1/admin/orders")
            .qs({ "filter[]": "payment_method_code_snapshot:eq:cod" })
            .loginAs(admin);
        codOnly.assertStatus(200);
        codOnly.assertAgainstApiSpec();
        const codIds = (codOnly.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(codIds, [Number(orderA.id)]);
        assert.notInclude(codIds, Number(orderB.id));

        const csv = await client
            .get("/api/v1/admin/orders")
            .qs({ "filter[]": "payment_method_code_snapshot:in:cod,zarinpal" })
            .loginAs(admin);
        csv.assertStatus(200);
        csv.assertAgainstApiSpec();
        const csvIds = (csv.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(csvIds, [Number(orderA.id), Number(orderB.id)]);

        const sourceOnly = await client.get("/api/v1/admin/orders").qs({ "filter[]": "created_via:eq:checkout" }).loginAs(admin);
        sourceOnly.assertStatus(200);
        sourceOnly.assertAgainstApiSpec();
        const sourceIds = (sourceOnly.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(sourceIds, [Number(orderA.id), Number(orderB.id)]);
    });

    test("country=<a>,<b> filters by billing-address country (multi-select)", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const mk = () => makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });
        const orderIR = await mk();
        const orderDE = await mk();
        const orderFR = await mk();
        const billing = (orderId: number, country: string) =>
            OrderAddress.create({
                orderId,
                kind: "billing",
                firstName: "A",
                lastName: "B",
                addressLine1: "x",
                city: "c",
                country,
            });
        await billing(Number(orderIR.id), "IR");
        await billing(Number(orderDE.id), "DE");
        await billing(Number(orderFR.id), "FR");

        const de = await client.get("/api/v1/admin/orders").qs({ country: "DE" }).loginAs(admin);
        de.assertStatus(200);
        de.assertAgainstApiSpec();
        const deIds = (de.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(deIds, [Number(orderDE.id)]);
        assert.notInclude(deIds, Number(orderIR.id));
        assert.notInclude(deIds, Number(orderFR.id));

        const multi = await client.get("/api/v1/admin/orders").qs({ country: "IR,DE" }).loginAs(admin);
        multi.assertStatus(200);
        const multiIds = (multi.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(multiIds, [Number(orderIR.id), Number(orderDE.id)]);
        assert.notInclude(multiIds, Number(orderFR.id));
    });
});

test.group("GET /api/v1/admin/orders?province", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("filters by the ship-to province by name, code or id, and names it on each row", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const tehran = await Region.findByOrFail("code", "IR-24");
        const isfahan = await Region.findByOrFail("code", "IR-11");
        const mk = () => makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });
        const address = (orderId: number, kind: "billing" | "shipping", regionId: number) =>
            OrderAddress.create({
                orderId,
                kind,
                firstName: "A",
                lastName: "B",
                addressLine1: "x",
                city: "c",
                country: "IR",
                regionId,
            });
        /** Billed and shipped to Tehran; billed in Tehran but shipped to Isfahan; billing only, in Isfahan. */
        const toTehran = await mk();
        await address(Number(toTehran.id), "billing", Number(tehran.id));
        await address(Number(toTehran.id), "shipping", Number(tehran.id));
        const shippedToIsfahan = await mk();
        await address(Number(shippedToIsfahan.id), "billing", Number(tehran.id));
        await address(Number(shippedToIsfahan.id), "shipping", Number(isfahan.id));
        const billedInIsfahan = await mk();
        await address(Number(billedInIsfahan.id), "billing", Number(isfahan.id));

        const ids = async (province: string) => {
            const response = await client.get("/api/v1/admin/orders").qs({ province }).loginAs(admin);
            response.assertStatus(200);
            response.assertAgainstApiSpec();
            return (response.body().data as Array<{ id: number }>).map((row) => row.id).sort((a, b) => a - b);
        };
        const isfahanOrders = [Number(shippedToIsfahan.id), Number(billedInIsfahan.id)].sort((a, b) => a - b);
        assert.deepEqual(await ids("تهران"), [Number(toTehran.id)]);
        assert.deepEqual(await ids("استان اصفهان"), isfahanOrders);
        assert.deepEqual(await ids("isfahan"), isfahanOrders);
        assert.deepEqual(await ids("IR-24"), [Number(toTehran.id)]);
        assert.deepEqual(await ids(String(isfahan.id)), isfahanOrders);
        assert.deepEqual(await ids("آتلانتیس"), []);

        const list = await client.get("/api/v1/admin/orders").loginAs(admin);
        const rows = list.body().data as Array<{ id: number; shipping_province: { code: string; name: string } | null }>;
        const row = (id: number) => rows.find((entry) => entry.id === id)?.shipping_province;
        assert.deepInclude(row(Number(shippedToIsfahan.id)), { code: "IR-11", name: "اصفهان" });
        assert.deepInclude(row(Number(billedInIsfahan.id)), { code: "IR-11" });

        const english = await client.get("/api/v1/admin/orders").header("Accept-Language", "en").loginAs(admin);
        const englishRow = (english.body().data as typeof rows).find((entry) => entry.id === Number(toTehran.id));
        assert.equal(englishRow?.shipping_province?.name, "Tehran");
    });
});

test.group("GET /api/v1/admin/orders (extended list shape)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("surfaces item_count, customer_name, risk_flags, and respects sort[]=grand_total:desc", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const small = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const big = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 250, price: 1_000_000 });

        const res = await client.get("/api/v1/admin/orders").qs({ "sort[]": "grand_total:desc", limit: 50 }).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data as Array<{
            id: number;
            item_count: number;
            risk_flags: string[];
            customer_name: string;
            payment_method_title: string | null;
        }>;
        assert.isAtLeast(data.length, 2);
        assert.equal(data[0].id, Number(big.id), "highest grand_total first when sort[]=grand_total:desc");
        const bigRow = data.find((row) => row.id === Number(big.id));
        assert.isDefined(bigRow);
        assert.isAtLeast(bigRow?.item_count ?? 0, 1);
        assert.include(bigRow?.risk_flags ?? [], "high_value");
        const smallRow = data.find((row) => row.id === Number(small.id));
        assert.isDefined(smallRow);
        assert.isArray(smallRow?.risk_flags);
        assert.isString(smallRow?.payment_method_title ?? "");
    });
});

test.group("GET /api/v1/admin/orders (TableView grammar)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("filter[]=status:eq:pending narrows to that status", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const draft = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const pending = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await client.post(`/api/v1/admin/orders/${pending.id}/status`).loginAs(admin).json({ to_status: "pending" });

        const res = await client.get("/api/v1/admin/orders").qs({ "filter[]": "status:eq:pending" }).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const ids = (res.body().data as Array<{ id: number; status: string }>).map((row) => row.id);
        assert.includeMembers(ids, [Number(pending.id)]);
        assert.notInclude(ids, Number(draft.id));
    });

    test("filter[]=status:in:draft,pending matches the union", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const draft = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const pending = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await client.post(`/api/v1/admin/orders/${pending.id}/status`).loginAs(admin).json({ to_status: "pending" });

        const res = await client.get("/api/v1/admin/orders").qs({ "filter[]": "status:in:draft,pending" }).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const ids = (res.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(ids, [Number(draft.id), Number(pending.id)]);
    });

    test("filter[]=grand_total:between:a,b inclusively bounds the value", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const small = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const mid = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 5, price: 1_000_000 });
        const big = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 50, price: 1_000_000 });

        const res = await client
            .get("/api/v1/admin/orders")
            .qs({ "filter[]": "grand_total:between:2000000,10000000" })
            .loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const ids = (res.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(ids, [Number(mid.id)]);
        assert.notInclude(ids, Number(small.id));
        assert.notInclude(ids, Number(big.id));
    });

    test("filter[]=billing_email:ilike:%@raayti.dev matches a substring", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const a = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });
        const b = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });
        const Order = (await import("#models/order")).default;
        const aRow = await Order.findOrFail(Number(a.id));
        aRow.billingEmail = "buyer@raayti.dev";
        await aRow.save();
        const bRow = await Order.findOrFail(Number(b.id));
        bRow.billingEmail = "buyer@example.com";
        await bRow.save();

        const res = await client
            .get("/api/v1/admin/orders")
            .qs({ "filter[]": "billing_email:ilike:%@raayti.dev" })
            .loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const ids = (res.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(ids, [Number(a.id)]);
        assert.notInclude(ids, Number(b.id));
    });

    test("filterOr[] entries compose as OR within the AND group", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const small = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const big = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 100, price: 1_000_000 });
        await client.post(`/api/v1/admin/orders/${small.id}/status`).loginAs(admin).json({ to_status: "pending" });

        /** Match orders whose status is `pending` OR whose total > 50M (the big one). */
        const res = await client
            .get("/api/v1/admin/orders")
            .qs({ "filterOr[]": ["status:eq:pending", "grand_total:gt:50000000"] })
            .loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const ids = (res.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(ids, [Number(small.id), Number(big.id)]);
    });

    test("rejects legacy per-list query params with 422 (strict mode)", async ({ client }) => {
        /** `view.compileStrict({ extras })` enforces the contract: any top-level query key that
         * is not a TableView wire key (`page` / `limit` / `filter` / `filterOr` / `sort`) nor a
         * declared endpoint extra (`q` / `trashed` for this endpoint) returns 422. Stale deep
         * links and old admin UIs surface explicitly instead of silently degrading. */
        const admin = await adminUser();
        const res = await client.get("/api/v1/admin/orders").qs({ status: "pending", source: "checkout" }).loginAs(admin);
        res.assertStatus(422);
    });

    test("rejects an unknown TableView field with 422", async ({ client }) => {
        const admin = await adminUser();
        const res = await client.get("/api/v1/admin/orders").qs({ "filter[]": "evil_field:eq:1" }).loginAs(admin);
        res.assertStatus(422);
    });

    test("rejects an op that's not allowed on the column type with 422", async ({ client }) => {
        const admin = await adminUser();
        /** `like` is a string op; `created_at` is datetime — should be rejected at validate time. */
        const res = await client.get("/api/v1/admin/orders").qs({ "filter[]": "created_at:like:foo" }).loginAs(admin);
        res.assertStatus(422);
    });

    test("trashed=true returns soft-deleted orders only", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const live = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });
        const dead = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });
        await client.delete(`/api/v1/admin/orders/${dead.id}`).loginAs(admin);

        const res = await client.get("/api/v1/admin/orders").qs({ trashed: true }).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const ids = (res.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(ids, [Number(dead.id)]);
        assert.notInclude(ids, Number(live.id));
    });

    test("q=<number> matches order_number OR id", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const o = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 500_000 });

        const res = await client
            .get("/api/v1/admin/orders")
            .qs({ q: String(o.orderNumber) })
            .loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const ids = (res.body().data as Array<{ id: number }>).map((row) => row.id);
        assert.includeMembers(ids, [Number(o.id)]);
    });

    test("requires authentication", async ({ client }) => {
        const res = await client.get("/api/v1/admin/orders");
        res.assertStatus(401);
    });

    test("requires admin role", async ({ client }) => {
        const { user } = await buyer();
        const res = await client.get("/api/v1/admin/orders").loginAs(user);
        res.assertStatus(401);
    });
});
