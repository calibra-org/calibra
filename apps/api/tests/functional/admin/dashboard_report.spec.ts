import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import type Order from "#models/order";
import User from "#models/user";
import { CacheTags } from "#services/cache_keys";
import { DASHBOARD_TZ } from "#services/reports/dashboard_service";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";
import { advanceOrderTo } from "#tests/helpers/refunds";
import { fixedStatementCount, payloadBytes, recordStatements, requestStatements } from "#tests/helpers/statements";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const URL = "/api/v1/admin/reports/dashboard";
const OTHER_TENANT_ID = 900_061;

interface Delta {
    value: number;
    previous: number;
    change: number | null;
    series: number[];
}

interface Summary {
    today: string;
    timezone: string;
    range: { days: number; start_date: string; end_date: string; previous_start_date: string; previous_end_date: string };
    kpis: {
        orders_today: Delta;
        revenue_today: Delta;
        awaiting_shipment: { value: number; overdue: number; series: number[] };
        new_customers: Delta;
    };
    sales: {
        total: number;
        previous_total: number;
        change: number | null;
        orders: number;
        series: { date: string; revenue: number; orders: number; previous_date: string; previous_revenue: number }[];
    };
    statuses: { total: number; rows: { status: string; count: number }[] };
    operations: {
        avg_processing_hours: number | null;
        cancellation_rate: number | null;
        previous_cancellation_rate: number | null;
        overdue_orders: number;
    };
    top_products: { product_id: number; units: number; revenue: number; low_stock: boolean }[];
    low_stock_bestsellers: number;
}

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

/** Noon of the shop day `daysAgo` days before today, Tehran time — safely inside that day. */
function shopNoon(daysAgo: number): DateTime {
    return DateTime.now().setZone(DASHBOARD_TZ).startOf("day").minus({ days: daysAgo }).set({ hour: 12 });
}

const sql = (at: DateTime) => at.toUTC().toSQL({ includeOffset: false });

async function stamp(order: Order, fields: { created?: DateTime; paid?: DateTime; completed?: DateTime }) {
    const update: Record<string, string | null> = {};
    if (fields.created) update.created_at = sql(fields.created);
    if (fields.paid) update.date_paid_at = sql(fields.paid);
    if (fields.completed) update.date_completed_at = sql(fields.completed);
    await db.from("orders").where("id", Number(order.id)).update(update);
}

async function placeOrder(productId: number, quantity: number, price: number, status: OrderStatus) {
    const order = await makeDraftOrder({ customerId: null, productId, quantity, price });
    if (status === OrderStatus.Cancelled) {
        await advanceOrderTo(order, OrderStatus.Pending);
        await order.refresh();
        order.status = OrderStatus.Cancelled;
        await order.save();
        return order;
    }
    await advanceOrderTo(order, status);
    return order;
}

async function ensureOtherTenant() {
    const now = DateTime.utc().toSQL()!;
    const plan = await db.from("plans").where("key", "starter").firstOrFail();
    await db
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: "dashboard-other",
            name: "Other shop",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
}

test.group("GET /api/v1/admin/reports/dashboard", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
    });

    test("rejects unauthenticated requests with 401", async ({ client }) => {
        const response = await client.get(URL);
        response.assertStatus(401);
    });

    test("rejects non-admin sessions with 403", async ({ client }) => {
        const user = await UserFactory.create();
        const response = await client.get(URL).withGuard("api").loginAs(user);
        response.assertStatus(403);
    });

    test("refuses a window that is not one of the dashboard periods", async ({ client }) => {
        const admin = await adminUser();
        const response = await client.get(URL).qs({ days: 5 }).withGuard("api").loginAs(admin);
        response.assertStatus(422);
    });

    test("an empty shop gets zeros, full-length series and no comparisons", async ({ client, assert }) => {
        const admin = await UserFactory.apply("admin").create();
        const response = await client.get(URL).qs({ days: 7 }).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();

        const data = (response.body() as { data: Summary }).data;
        assert.equal(data.timezone, "Asia/Tehran");
        assert.equal(data.today, DateTime.now().setZone(DASHBOARD_TZ).toISODate());
        assert.equal(data.range.days, 7);
        assert.equal(data.range.end_date, data.today);
        assert.equal(data.range.start_date, DateTime.fromISO(data.today).minus({ days: 6 }).toISODate());
        assert.equal(data.range.previous_end_date, DateTime.fromISO(data.today).minus({ days: 7 }).toISODate());
        assert.deepEqual(data.kpis.orders_today, { value: 0, previous: 0, change: null, series: [0, 0, 0, 0, 0, 0, 0] });
        assert.deepEqual(data.kpis.revenue_today.series, [0, 0, 0, 0, 0, 0, 0]);
        assert.deepEqual(data.kpis.awaiting_shipment, { value: 0, overdue: 0, series: [0, 0, 0, 0, 0, 0, 0] });
        assert.equal(data.kpis.new_customers.value, 0);
        assert.lengthOf(data.sales.series, 7);
        assert.equal(data.sales.series[0]!.date, data.range.start_date);
        assert.equal(data.sales.series[0]!.previous_date, data.range.previous_start_date);
        assert.equal(data.sales.total, 0);
        assert.isNull(data.sales.change);
        assert.deepEqual(data.statuses, { total: 0, rows: [] });
        assert.deepEqual(data.operations, {
            avg_processing_hours: null,
            cancellation_rate: null,
            previous_cancellation_rate: null,
            overdue_orders: 0,
        });
        assert.deepEqual(data.top_products, []);
        assert.equal(data.low_stock_bestsellers, 0);
    });

    test("a staff order (D21) never counts in sales, the status mix or top products, but stays in the queue", async ({
        client,
        assert,
    }) => {
        const admin = await adminUser();
        const phone = await createTaxableProduct({ regularPrice: 1_000_000 });
        const real = await placeOrder(Number(phone.id), 1, 1_000_000, OrderStatus.Completed);
        await stamp(real, { paid: shopNoon(0).set({ hour: 1 }) });
        const staff = await placeOrder(Number(phone.id), 5, 1_000_000, OrderStatus.Processing);
        await stamp(staff, { paid: shopNoon(0).set({ hour: 2 }) });
        await db.from("orders").where("id", Number(staff.id)).update({ placed_by_staff: true });

        const response = await client.get(URL).qs({ days: 7 }).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = (response.body() as { data: Summary }).data;
        assert.equal(data.kpis.orders_today.value, 1);
        assert.equal(data.sales.orders, 1);
        assert.deepEqual(data.statuses.rows, [{ status: "completed", count: 1 }]);
        assert.equal(data.top_products[0]?.units, 1, "the staff order's 5 units are left out");
        assert.equal(data.kpis.awaiting_shipment.value, 1, "the owner still has to ship or cancel it");
    });

    test("computes today, the trend, the status mix and the fulfilment metrics in shop days", async ({ client, assert }) => {
        const admin = await adminUser();
        const phone = await createTaxableProduct({ regularPrice: 1_000_000 });
        const case_ = await createTaxableProduct({ regularPrice: 300_000 });

        /** Today: one completed order (2 × 1,000,000, paid at 01:00 and completed at 06:00) and one cancelled. */
        const completed = await placeOrder(Number(phone.id), 2, 1_000_000, OrderStatus.Completed);
        const todayStart = shopNoon(0).set({ hour: 0 });
        await stamp(completed, { paid: todayStart.set({ hour: 1 }), completed: todayStart.set({ hour: 6 }) });
        await placeOrder(Number(case_.id), 1, 300_000, OrderStatus.Cancelled);

        /** Yesterday: a processing order paid three days ago — overdue. */
        const yesterday = await placeOrder(Number(case_.id), 1, 300_000, OrderStatus.Processing);
        await stamp(yesterday, { created: shopNoon(1), paid: shopNoon(3) });

        /** Twenty days ago: the previous 14-day period. Still processing, so it is waiting and overdue too. */
        const older = await placeOrder(Number(case_.id), 2, 250_000, OrderStatus.Processing);
        await stamp(older, { created: shopNoon(20), paid: shopNoon(20) });

        /** A draft today never counts. */
        await makeDraftOrder({ customerId: null, productId: Number(phone.id), quantity: 9, price: 1_000_000 });

        /** The phone is running out (3 left, threshold 10). */
        await db
            .from("inventory_items")
            .where("product_id", Number(phone.id))
            .update({ stock_quantity: 3, low_stock_threshold: 10 });

        /** New customers: the admin's own record (today) and one created on this weekday last week. */
        const weekAgo = await Customer.create({
            firstName: "Old",
            lastName: "Friend",
            countryDefault: "IR",
            isPayingCustomer: false,
        });
        await db
            .from("customers")
            .where("id", Number(weekAgo.id))
            .update({ created_at: sql(shopNoon(7)) });

        const response = await client.get(URL).qs({ days: 14 }).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = (response.body() as { data: Summary }).data;

        assert.equal(data.kpis.orders_today.value, 2);
        assert.equal(data.kpis.orders_today.previous, 1);
        assert.equal(data.kpis.orders_today.change, 1);
        assert.lengthOf(data.kpis.orders_today.series, 14);
        assert.equal(data.kpis.orders_today.series.at(-1), 2);
        assert.equal(data.kpis.orders_today.series.at(-2), 1);

        assert.equal(data.kpis.revenue_today.value, 2_000_000);
        assert.equal(data.kpis.revenue_today.previous, 300_000);
        assert.closeTo(data.kpis.revenue_today.change!, (2_000_000 - 300_000) / 300_000, 0.0001);

        assert.equal(data.kpis.awaiting_shipment.value, 2);
        assert.equal(data.kpis.awaiting_shipment.overdue, 2);
        assert.equal(data.kpis.awaiting_shipment.series.at(-1), 1, "the completed order was paid today");
        assert.equal(data.kpis.awaiting_shipment.series.at(-4), 1, "the overdue order was paid three days ago");

        assert.equal(data.kpis.new_customers.value, 1);
        assert.equal(data.kpis.new_customers.previous, 1);
        assert.equal(data.kpis.new_customers.change, 0);

        assert.equal(data.sales.total, 2_300_000);
        assert.equal(data.sales.previous_total, 500_000);
        assert.closeTo(data.sales.change!, 3.6, 0.0001);
        assert.equal(data.sales.orders, 3);
        const olderPoint = data.sales.series.find((point) => point.previous_date === shopNoon(20).toISODate());
        assert.equal(olderPoint?.previous_revenue, 500_000);

        assert.equal(data.statuses.total, 3);
        assert.sameDeepMembers(data.statuses.rows, [
            { status: "completed", count: 1 },
            { status: "processing", count: 1 },
            { status: "cancelled", count: 1 },
        ]);

        assert.equal(data.operations.avg_processing_hours, 5);
        assert.closeTo(data.operations.cancellation_rate!, 1 / 3, 0.0001);
        assert.equal(data.operations.previous_cancellation_rate, 0);
        assert.equal(data.operations.overdue_orders, 2);

        assert.deepEqual(
            data.top_products.map((row) => [row.product_id, row.units, row.low_stock]),
            [
                [Number(phone.id), 2, true],
                [Number(case_.id), 1, false],
            ],
        );
        assert.equal(data.low_stock_bestsellers, 1);
    });

    test("never counts another shop's orders or customers", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await placeOrder(Number(product.id), 1, 1_000_000, OrderStatus.Completed);
        const foreign = await placeOrder(Number(product.id), 4, 1_000_000, OrderStatus.Processing);

        await ensureOtherTenant();
        await db.from("order_line_items").where("order_id", Number(foreign.id)).update({ tenant_id: OTHER_TENANT_ID });
        await db.from("orders").where("id", Number(foreign.id)).update({ tenant_id: OTHER_TENANT_ID });
        const stranger = await Customer.create({
            firstName: "Other",
            lastName: "Shop",
            countryDefault: "IR",
            isPayingCustomer: false,
        });
        await db.from("customers").where("id", Number(stranger.id)).update({ tenant_id: OTHER_TENANT_ID });

        const response = await client.get(URL).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = (response.body() as { data: Summary }).data;

        assert.equal(data.kpis.orders_today.value, 1);
        assert.equal(data.kpis.revenue_today.value, 1_000_000);
        assert.equal(data.kpis.awaiting_shipment.value, 0);
        assert.equal(data.kpis.new_customers.value, 1);
        assert.equal(data.statuses.total, 1);
        assert.deepEqual(
            data.top_products.map((row) => row.units),
            [1],
        );

        await db.from("order_line_items").where("tenant_id", OTHER_TENANT_ID).delete();
        await db.from("orders").where("tenant_id", OTHER_TENANT_ID).delete();
        await db.from("customers").where("tenant_id", OTHER_TENANT_ID).delete();
    });

    test("serves a warm read from the cache and refreshes after the reports tag is busted", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await placeOrder(Number(product.id), 1, 1_000_000, OrderStatus.Completed);

        const first = await client.get(URL).withGuard("api").loginAs(admin);
        first.assertStatus(200);
        assert.equal((first.body() as { data: Summary }).data.kpis.orders_today.value, 1);

        /** Written straight to the table: no event, no invalidation, so the cached slot still answers. */
        await stamp(order, { created: shopNoon(1) });
        const warm = await client.get(URL).withGuard("api").loginAs(admin);
        warm.assertStatus(200);
        warm.assertAgainstApiSpec();
        assert.equal((warm.body() as { data: Summary }).data.kpis.orders_today.value, 1);

        await cache.deleteByTag({ tags: [CacheTags.adminReports(TEST_TENANT_ID)] });
        const fresh = await client.get(URL).withGuard("api").loginAs(admin);
        fresh.assertStatus(200);
        assert.equal((fresh.body() as { data: Summary }).data.kpis.orders_today.value, 0);
        assert.equal((fresh.body() as { data: Summary }).data.kpis.orders_today.previous, 1);
    });

    test("a placed order refreshes the cached dashboard", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });

        const before = await client.get(URL).withGuard("api").loginAs(admin);
        before.assertStatus(200);
        assert.equal((before.body() as { data: Summary }).data.kpis.orders_today.value, 0);

        await placeOrder(Number(product.id), 1, 1_000_000, OrderStatus.Processing);
        const after = await client.get(URL).withGuard("api").loginAs(admin);
        after.assertStatus(200);
        assert.equal((after.body() as { data: Summary }).data.kpis.orders_today.value, 1);
        assert.equal((after.body() as { data: Summary }).data.kpis.awaiting_shipment.value, 1);
    });

    /**
     * The summary's budgets (docs/performance-round-2.md §7.3): a cold read computes every card in a
     * bounded number of statements, a warm read answers from the cache with no statement of its
     * own, and the whole summary stays a few KB. Statements are counted on a bearer token, so the
     * test client's own token write stays out of the window.
     */
    test("a cold read stays within its statement budget, a warm read runs none of its own, and the summary stays small", async ({
        client,
        assert,
    }) => {
        const admin = await adminUser();
        const bearer = (await User.accessTokens.create(admin)).value!.release();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await placeOrder(Number(product.id), 1, 1_000_000, OrderStatus.Completed);
        await cache.deleteByTag({ tags: [CacheTags.adminReports(TEST_TENANT_ID)] });
        const get = () => client.get(URL).header("Authorization", `Bearer ${bearer}`).header("X-Raayti-Tenant", TEST_TENANT_SLUG);
        const own = (statements: string[]) => {
            const request = requestStatements(statements);
            return request.length - fixedStatementCount(request);
        };

        const miss = await recordStatements(get);
        miss.result.assertStatus(200);
        const hit = await recordStatements(get);
        hit.result.assertStatus(200);

        /** Measured at integration: 5 statements of its own on a miss, 2.3 KB. */
        assert.isAtMost(own(miss.statements), 5);
        assert.equal(own(hit.statements), 0);
        assert.isAtMost(payloadBytes(miss.result.body()), 3 * 1024);
    });
});
