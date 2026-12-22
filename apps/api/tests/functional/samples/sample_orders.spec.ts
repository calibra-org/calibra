import router from "@adonisjs/core/services/router";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { UserFactory } from "#factories/user_factory";
import PaymentGateway from "#models/payment_gateway";
import type User from "#models/user";
import { staffShopsSummary } from "#services/accounts/staff_shops_summary";
import { FleetMetricsService } from "#services/platform/fleet_metrics_service";
import { UsageRollupService } from "#services/platform/usage_rollup_service";
import { loadOrders } from "#services/recs/signals";
import { hadRecentActivity } from "#services/recs/trending";
import { SampleDataService } from "#services/samples/sample_data_service";
import { createTaxableProduct } from "#tests/helpers/cart";
import { iranRegionId, makeDraftOrder } from "#tests/helpers/orders";
import { markedIds, resetSamples, sampleStatus, sampleTableCounts, seedSamples } from "#tests/helpers/samples";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

const owner = (): Promise<User> => UserFactory.apply("owner").create();

/** A cart holding `productId` that only needs to be submitted (cash on delivery). */
async function readyCart(client: ApiClient, productId: number): Promise<string> {
    const regionId = await iranRegionId();
    const gateway = await PaymentGateway.findByOrFail("code", "cod");
    const added = await client.post("/api/v1/cart/items").json({ product_id: productId, quantity: 1 });
    added.assertStatus(200);
    const token = added.cookie("cart_token")!.value as string;
    await client
        .post("/api/v1/cart/customer")
        .cookie("cart_token", token)
        .json({ country: "IR", region_id: regionId, postcode: "1234567890" });
    const draft = await client
        .put("/api/v1/checkout")
        .cookie("cart_token", token)
        .json({
            billing_address: {
                first_name: "S",
                last_name: "T",
                address_line_1: "Vali-Asr 1",
                city: "Tehran",
                country: "IR",
                region_id: regionId,
                postcode: "1234567890",
                phone: "+989121234567",
                email: "t@example.test",
            },
            payment_gateway_id: Number(gateway.id),
        });
    draft.assertStatus(200);
    return token;
}

const submit = (client: ApiClient, token: string) =>
    client
        .post("/api/v1/checkout/submit")
        .cookie("cart_token", token)
        .header("Accept-Language", "fa")
        .header("Idempotency-Key", `samples-${token.slice(0, 20)}`);

test.group("Samples / orders", (group) => {
    group.each.setup(() => resetSamples());
    group.teardown(() => resetSamples());

    test("every write on a sample order is refused, whatever the route", async ({ client, assert }) => {
        await seedSamples();
        const admin = await owner();
        const orderId = (await markedIds("order")).at(-1)!;
        const before = await db.from("orders").where("id", orderId).first();
        const history = (await sampleTableCounts()).order_status_history;

        const writes = Object.values(router.toJSON())
            .flat()
            .filter((route) => /^\/api\/v1\/admin\/orders\/:(id|order_id)\b/.test(route.pattern))
            .flatMap((route) =>
                route.methods
                    .filter((method) => !["GET", "HEAD"].includes(method))
                    .map((method) => ({ method, pattern: route.pattern })),
            );
        assert.isAbove(writes.length, 20);
        for (const { method, pattern } of writes) {
            const path = pattern.replace(/:(id|order_id)\b/, String(orderId)).replace(/:[a-zA-Z_]+/g, "1");
            const res = await client.request(path, method).loginAs(admin).json({});
            assert.equal(res.status(), 409, `${method} ${pattern}`);
            assert.equal(res.body().errors[0].code, "E_SAMPLE_ORDER", `${method} ${pattern}`);
        }
        for (const body of [{ update: [{ id: orderId, status: "completed" }] }, { delete: [orderId] }]) {
            const res = await client.post("/api/v1/admin/orders/batch").loginAs(admin).json(body);
            assert.equal(res.status(), 409);
            assert.equal(res.body().errors[0].code, "E_SAMPLE_ORDER");
        }
        assert.deepEqual(await db.from("orders").where("id", orderId).first(), before);
        assert.equal((await sampleTableCounts()).order_status_history, history);
    });

    test("a real order next to the samples can still be changed", async ({ client }) => {
        await seedSamples();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 1_000_000 });
        const res = await client
            .post(`/api/v1/admin/orders/${order.id}/status`)
            .loginAs(await owner())
            .json({ to_status: "pending" });
        res.assertStatus(200);
    });

    test("lists and details say which rows are samples", async ({ client, assert }) => {
        await seedSamples();
        const own = await createTaxableProduct({ regularPrice: 1_000_000 });
        const admin = await owner();
        const paths = {
            product: ["/api/v1/admin/products", "/api/v1/admin/products?view=summary"],
            order: ["/api/v1/admin/orders"],
            customer: ["/api/v1/admin/customers"],
            category: ["/api/v1/admin/categories"],
        } as const;
        for (const [kind, urls] of Object.entries(paths)) {
            const marked = new Set(await markedIds(kind as keyof typeof paths));
            for (const url of urls) {
                const res = await client.get(url).loginAs(admin);
                res.assertStatus(200);
                res.assertAgainstApiSpec();
                const rows = res.body().data as Array<{ id: number; is_sample: boolean }>;
                assert.isAtLeast(rows.length, marked.size, url);
                for (const row of rows) assert.equal(row.is_sample, marked.has(Number(row.id)), `${url} ${row.id}`);
            }
            const [id] = [...marked];
            const base = urls[0];
            const detail = await client.get(`${base}/${id}`).loginAs(admin);
            detail.assertStatus(200);
            detail.assertAgainstApiSpec();
            assert.isTrue(detail.body().data.is_sample, `${base}/${id}`);
        }
        const shop = await client.get("/api/v1/products").qs({ limit: 50 });
        const cards = await client.get("/api/v1/products").qs({ limit: 50, fields: "card" });
        for (const res of [shop, cards]) {
            res.assertStatus(200);
            assert.lengthOf(res.body().data, 9);
            for (const row of res.body().data) assert.equal(row.is_sample, Number(row.id) !== Number(own.id));
        }
        const slug = shop.body().data.find((row: { is_sample: boolean }) => row.is_sample).slug;
        const page = await client.get(`/api/v1/products/${encodeURIComponent(slug)}`);
        assert.isTrue(page.body().data.is_sample);
    });

    test("a shopper can fill the cart with a sample but not order it", async ({ client, assert }) => {
        await seedSamples();
        const [productId] = await markedIds("product");
        const token = await readyCart(client, productId);
        const refused = await submit(client, token);
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].code, "E_SAMPLE_PRODUCT");
        assert.match(refused.body().errors[0].message, /[\u0600-\u06FF]/);
        assert.lengthOf(await markedIds("order"), 7, "a refused order retires nothing");

        await client
            .patch(`/api/v1/admin/products/${productId}`)
            .loginAs(await owner())
            .json({ regular_price: 5_000_000, sale_price: null });
        const cart = await client.get("/api/v1/cart").cookie("cart_token", token);
        cart.assertStatus(200);
        const fresh = await readyCart(client, productId);
        (await submit(client, fresh)).assertStatus(200);
    });

    test("the first real order retires the sample orders and customers, not the products", async ({ client, assert }) => {
        await seedSamples();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const res = await submit(client, await readyCart(client, Number(product.id)));
        res.assertStatus(200);
        assert.equal(res.body().data.order_number, 1000);
        assert.deepInclude(await sampleStatus(), { state: "ready", products: 8, orders: 0, customers: 0 });
        const left = await db.from("orders").where("tenant_id", TEST_TENANT_ID).select("created_via");
        assert.deepEqual(
            left.map((row) => row.created_via),
            ["checkout"],
        );
    });

    test("{name} does not retire the samples")
        .with([
            { name: "an unpaid online order", patch: { status: "pending", payment_method_code_snapshot: "zarinpal" } },
            {
                name: "a paid order the staff placed",
                patch: { status: "processing", placed_by_staff: true, date_paid_at: new Date() },
            },
            {
                name: "an order typed in by the staff",
                patch: { status: "processing", created_via: "admin", date_paid_at: new Date() },
            },
            { name: "a cancelled order", patch: { status: "cancelled" } },
            { name: "an open checkout", patch: { status: "draft" } },
        ])
        .run(async ({ assert }, { patch }) => {
            await seedSamples();
            const product = await createTaxableProduct({ regularPrice: 1_000_000 });
            const order = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 1_000_000 });
            await db.from("orders").where("id", String(order.id)).update(patch);
            assert.isFalse(await runInTestTenant(() => SampleDataService.retireOrders()));
            assert.lengthOf(await markedIds("order"), 7);
        });

    test("samples never count as the shop's activity, a real order does", async ({ assert }) => {
        await seedSamples();
        const fleet = new FleetMetricsService();
        const today = DateTime.utc();
        const read = async () => {
            const usage = await fleet.tenantUsageCounters(TEST_TENANT_ID);
            const window = { from: today.minus({ days: 30 }).toJSDate(), to: today.plus({ hours: 1 }).toJSDate() };
            const rollup = new UsageRollupService();
            for (let back = 0; back <= 13; back += 1) await rollup.rollupDay(today.minus({ days: back }).toISODate()!);
            const usageRows = (await db.from("tenant_usage_daily").where("tenant_id", TEST_TENANT_ID).select("*")) as Array<
                Record<string, unknown>
            >;
            return {
                usage,
                orders: (await runInTestTenant(() => loadOrders(window))).length,
                active: await runInTestTenant(() => hadRecentActivity()),
                rolled: usageRows.map((row) => `${String(row.metric)}=${Number(row.value)}`).filter((row) => !row.endsWith("=0")),
            };
        };
        await db.from("tenant_usage_daily").where("tenant_id", TEST_TENANT_ID).delete();
        const sampled = await read();
        assert.deepEqual(sampled.rolled, []);
        assert.equal(sampled.orders, 0);
        assert.isFalse(sampled.active);
        const { accountId } = await owner();
        const switcher = async () =>
            (await staffShopsSummary(Number(accountId), null)).data.find((shop) => shop.shop_id === TEST_TENANT_ID)!;
        assert.deepInclude((await switcher()).metrics, { orders_30d: 0, revenue_30d: 0, awaiting_shipment: 0 });
        assert.deepInclude(sampled.usage, { ordersTotal: 0, products: 0, customersTotal: 0, storageBytes: 0 });

        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await db.from("orders").where("id", String(order.id)).update({ status: "processing", date_paid_at: new Date() });
        const real = await read();
        assert.equal(real.orders, 1);
        assert.isTrue(real.active);
        assert.deepInclude(real.usage, { ordersTotal: 1, products: 1 });
        await db.from("tenant_usage_daily").where("tenant_id", TEST_TENANT_ID).delete();
    });
});
