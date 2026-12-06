import cache from "@adonisjs/cache/services/main";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderLineItem from "#models/order_line_item";
import { CacheKeys } from "#services/cache_keys";
import { FRESH_COALESCE_MS, getOrSetFresh, setReportCacheClock } from "#services/reports/report_cache";
import { createTaxableProduct } from "#tests/helpers/cart";
import { nextTestNumber } from "#tests/helpers/orders";
import { resetWithPhase07 } from "#tests/helpers/refunds";

/**
 * `?fresh=1` on the admin reports (the Analytics refresh button): a normal read is served from the
 * cache, a fresh read recomputes and replaces the entry (new `generated_at`, and the next normal
 * read sees it), fresh reads are coalesced to one recompute per key every ten seconds, and the
 * coalescing never crosses shops because every report key carries the tenant.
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

/** A counted order the cache layer never hears about (no event, no tag bust). */
async function silentOrder(productId: number, amount: number) {
    const order = await Order.create({
        orderNumber: await nextTestNumber("order"),
        status: OrderStatus.Processing,
        customerId: null,
        currency: "IRR",
        currencyDisplay: "IRT",
        pricesIncludeTax: true,
        createdVia: "checkout",
        itemsTotal: amount,
        taxTotal: 0,
        shippingTotal: 0,
        shippingTaxTotal: 0,
        discountTotal: 0,
        grandTotal: amount,
    });
    await OrderLineItem.create({
        orderId: order.id,
        productId,
        variationId: null,
        nameSnapshot: "Test product",
        skuSnapshot: "SKU",
        quantity: 1,
        priceSnapshot: amount,
        subtotal: amount,
        subtotalTax: 0,
        total: amount,
        totalTax: 0,
        taxClassIdSnapshot: null,
        attributesSnapshot: {},
    });
}

const window = () => ({
    date_from: DateTime.utc().minus({ days: 7 }).toISODate()!,
    date_to: DateTime.utc().plus({ days: 1 }).toISODate()!,
});

interface Stats {
    totals: { net_sales: number };
    generated_at: string;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test.group("Admin reports — fresh reads (?fresh=1)", (group) => {
    let now = Date.now();
    group.each.setup(async () => {
        await resetWithPhase07();
        await cache.clear();
        now = Date.now();
        setReportCacheClock(() => now);
        return () => setReportCacheClock();
    });

    test("a normal read is served from the cache", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 100_000 });
        await silentOrder(Number(product.id), 100_000);
        const w = window();

        const cold = await client.get("/api/v1/admin/reports/sales-stats").qs(w).withGuard("api").loginAs(admin);
        cold.assertStatus(200);
        assert.equal(cold.header("x-raayti-cache"), "miss");

        await silentOrder(Number(product.id), 50_000);
        await tick();
        const warm = await client.get("/api/v1/admin/reports/sales-stats").qs(w).withGuard("api").loginAs(admin);
        warm.assertStatus(200);
        assert.equal(warm.header("x-raayti-cache"), "hit");
        assert.equal((warm.body() as Stats).totals.net_sales, 100_000);
        assert.equal((warm.body() as Stats).generated_at, (cold.body() as Stats).generated_at);
    });

    test("a fresh read recomputes, moves generated_at and replaces the entry", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 100_000 });
        await silentOrder(Number(product.id), 100_000);
        const w = window();

        const cold = await client.get("/api/v1/admin/reports/sales-stats").qs(w).withGuard("api").loginAs(admin);
        await silentOrder(Number(product.id), 50_000);
        await tick();

        const fresh = await client
            .get("/api/v1/admin/reports/sales-stats")
            .qs({ ...w, fresh: "1" })
            .withGuard("api")
            .loginAs(admin);
        fresh.assertStatus(200);
        fresh.assertAgainstApiSpec();
        assert.equal(fresh.header("x-raayti-cache"), "miss");
        assert.equal((fresh.body() as Stats).totals.net_sales, 150_000);
        assert.isAbove(Date.parse((fresh.body() as Stats).generated_at), Date.parse((cold.body() as Stats).generated_at));

        /** The recompute replaced the entry: the next normal read is a hit on the new numbers. */
        const next = await client.get("/api/v1/admin/reports/sales-stats").qs(w).withGuard("api").loginAs(admin);
        assert.equal(next.header("x-raayti-cache"), "hit");
        assert.equal((next.body() as Stats).generated_at, (fresh.body() as Stats).generated_at);
        assert.equal((next.body() as Stats).totals.net_sales, 150_000);
    });

    test("fresh reads are coalesced to one recompute per key every ten seconds", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 100_000 });
        await silentOrder(Number(product.id), 100_000);
        const w = { ...window(), fresh: "1" };

        const first = await client.get("/api/v1/admin/reports/sales-stats").qs(w).withGuard("api").loginAs(admin);
        assert.equal(first.header("x-raayti-cache"), "miss");

        await silentOrder(Number(product.id), 50_000);
        await tick();
        now += FRESH_COALESCE_MS - 1;
        const throttled = await client.get("/api/v1/admin/reports/sales-stats").qs(w).withGuard("api").loginAs(admin);
        throttled.assertStatus(200);
        assert.equal(throttled.header("x-raayti-cache"), "hit");
        assert.equal((throttled.body() as Stats).generated_at, (first.body() as Stats).generated_at);
        assert.equal((throttled.body() as Stats).totals.net_sales, 100_000);

        now += 1;
        const again = await client.get("/api/v1/admin/reports/sales-stats").qs(w).withGuard("api").loginAs(admin);
        assert.equal(again.header("x-raayti-cache"), "miss");
        assert.equal((again.body() as Stats).totals.net_sales, 150_000);
        assert.notEqual((again.body() as Stats).generated_at, (first.body() as Stats).generated_at);
    });

    test("concurrent fresh reads of one key share one recompute", async ({ assert }) => {
        const key = CacheKeys.admin.report(1, "fresh-concurrency", {}, "fa");
        let runs = 0;
        const factory = async () => {
            runs += 1;
            await tick();
            return runs;
        };
        const results = await Promise.all([1, 2, 3].map(() => getOrSetFresh(true, { key, ttl: "5m", factory })));
        assert.equal(runs, 1);
        assert.deepEqual(results, [1, 1, 1]);
    });

    test("the coalescing window and the entries are per shop", async ({ assert }) => {
        const keyA = CacheKeys.admin.report(1, "sales-stats", { from: "2026-11-01" }, "fa");
        const keyB = CacheKeys.admin.report(2, "sales-stats", { from: "2026-11-01" }, "fa");
        assert.notEqual(keyA, keyB);

        const a = await getOrSetFresh(true, { key: keyA, ttl: "5m", factory: () => "shop-a" });
        /** Shop B asks for fresh numbers inside shop A's window: B is not throttled by A. */
        let bRuns = 0;
        const b = await getOrSetFresh(true, {
            key: keyB,
            ttl: "5m",
            factory: () => {
                bRuns += 1;
                return "shop-b";
            },
        });
        assert.equal(a, "shop-a");
        assert.equal(b, "shop-b");
        assert.equal(bRuns, 1);

        /** Each shop's normal read sees only its own entry. */
        assert.equal(await getOrSetFresh(false, { key: keyA, ttl: "5m", factory: () => "recomputed" }), "shop-a");
        assert.equal(await getOrSetFresh(false, { key: keyB, ttl: "5m", factory: () => "recomputed" }), "shop-b");

        /** And A's next fresh read inside its own window is still coalesced. */
        assert.equal(await getOrSetFresh(true, { key: keyA, ttl: "5m", factory: () => "again" }), "shop-a");
    });

    test("every report the analytics refresh covers accepts fresh=1", async ({ client }) => {
        const admin = await adminUser();
        const w = window();
        const paths: Array<[string, Record<string, string>]> = [
            ["/api/v1/admin/reports/dashboard", {}],
            ["/api/v1/admin/reports/top-products", { date_from: w.date_from, date_to: w.date_to }],
            ["/api/v1/admin/reports/top-categories", { date_from: w.date_from, date_to: w.date_to }],
            ["/api/v1/admin/reports/coupons-stats", w],
            ["/api/v1/admin/reports/revenue", w],
            ["/api/v1/admin/reports/orders", w],
            ["/api/v1/admin/reports/products", w],
            ["/api/v1/admin/reports/categories", w],
            ["/api/v1/admin/reports/coupons", w],
            ["/api/v1/admin/reports/taxes", w],
            ["/api/v1/admin/reports/stock", {}],
            ["/api/v1/admin/reports/audience", w],
            ["/api/v1/admin/reports/audience/sources", w],
            ["/api/v1/admin/reports/audience/pages", w],
            ["/api/v1/admin/reports/audience/vitals", w],
            ["/api/v1/admin/insights/regional/provinces", {}],
        ];
        for (const [path, qs] of paths) {
            await client.get(path).qs(qs).withGuard("api").loginAs(admin);
            const fresh = await client
                .get(path)
                .qs({ ...qs, fresh: "1" })
                .withGuard("api")
                .loginAs(admin);
            fresh.assertStatus(200);
            fresh.assertAgainstApiSpec();
            fresh.assertHeader("x-raayti-cache", "miss");
        }
    });
});
