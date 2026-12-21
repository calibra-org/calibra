import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { can } from "#authz/capabilities";
import { MEMBER_ROLES, type MemberRole } from "#authz/roles";
import { OrderStatus } from "#enums/order_status";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { metricsForRole, SUMMARY_DAYS } from "#services/accounts/staff_shops_summary";
import { DASHBOARD_TZ } from "#services/reports/dashboard_service";
import { createTaxableProduct } from "#tests/helpers/cart";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";
import { advanceOrderTo } from "#tests/helpers/refunds";
import { dropStaffShops, ensureShop, joinShop, STAFF_SHOPS } from "#tests/helpers/staff";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const URL = "/api/v1/staff/shops/summary";
const OWNER = "owner@shops-summary.test";
const OUTSIDER = "outsider@shops-summary.test";

interface Metrics {
    orders_today: number | null;
    orders_30d: number | null;
    revenue_today: number | null;
    revenue_30d: number | null;
    revenue_series: number[] | null;
    awaiting_shipment: number | null;
    overdue: number | null;
    pending_reviews: number | null;
    open_returns: number | null;
}

interface Shop {
    shop_id: number;
    slug: string;
    role: MemberRole;
    storefront_url: string;
    address: string;
    metrics: Metrics | null;
}

/** Two paid orders in the test shop: one completed today, one still to ship, paid three days ago. */
async function seedOrders() {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const today = DateTime.now().setZone(DASHBOARD_TZ).startOf("day").set({ hour: 1 });
    const done = await makeDraftOrder({ productId: Number(product.id), quantity: 2, price: 1_000_000 });
    await advanceOrderTo(done, OrderStatus.Completed);
    const queued = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 500_000 });
    await advanceOrderTo(queued, OrderStatus.Processing);
    const threeDaysAgo = today.minus({ days: 3 }).toUTC().toSQL({ includeOffset: false });
    await db
        .from("orders")
        .where("id", Number(done.id))
        .update({ created_at: today.toUTC().toSQL({ includeOffset: false }) });
    await db.from("orders").where("id", Number(queued.id)).update({ created_at: threeDaysAgo, date_paid_at: threeDaysAgo });
}

const shopsOf = (body: unknown): Shop[] => (body as { data: Shop[] }).data;

/** `GET /api/v1/staff/shops/summary`: the shop list's per-shop detail (`docs/multi-workspace.md` §2.1.1). */
test.group("staff auth / shops summary", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await resetPhase05();
        await dropStaffShops();
        await ensureShop(STAFF_SHOPS.a);
        await ensureShop(STAFF_SHOPS.b, "suspended");
        return async () => {
            await dropStaffShops();
        };
    });

    test("needs an account token", async ({ client }) => {
        (await client.get(URL)).assertStatus(401);
    });

    test("lists every membership with its address and headline numbers", async ({ client, assert }) => {
        const owner = await createMember({ email: OWNER, role: "owner" });
        await joinShop(OWNER, STAFF_SHOPS.b.id, "admin");
        await seedOrders();

        const res = await client
            .get(URL)
            .header("X-Raayti-Tenant", "")
            .bearerToken(await staffBearer(owner));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as { meta: { days: number; timezone: string } };
        assert.equal(body.meta.days, SUMMARY_DAYS);
        assert.equal(body.meta.timezone, "Asia/Tehran");

        const shops = shopsOf(res.body());
        assert.deepEqual(
            shops.map((shop) => [shop.slug, shop.role]),
            [
                [TEST_TENANT_SLUG, "owner"],
                [STAFF_SHOPS.b.slug, "admin"],
            ],
        );
        const own = shops[0]!;
        assert.equal(own.address, own.storefront_url.replace(/^https?:\/\//, ""));
        assert.include(own.address, TEST_TENANT_SLUG);
        assert.deepInclude(own.metrics!, {
            orders_today: 1,
            orders_30d: 2,
            revenue_today: 2_000_000,
            revenue_30d: 2_500_000,
            awaiting_shipment: 1,
            overdue: 1,
            pending_reviews: 0,
            open_returns: 0,
        });
        assert.lengthOf(own.metrics!.revenue_series!, SUMMARY_DAYS);
        assert.equal(own.metrics!.revenue_series!.at(-1), 2_000_000);
        assert.isNull(shops[1]!.metrics, "a suspended shop has no numbers");
    });

    test("a member never sees another account's shops or numbers", async ({ client, assert }) => {
        await createMember({ email: OWNER, role: "owner" });
        await seedOrders();
        const outsider = await createMember({ email: OUTSIDER, role: "staff", tenantId: STAFF_SHOPS.a.id });

        const res = await client.get(URL).bearerToken(await staffBearer(outsider));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const shops = shopsOf(res.body());
        assert.deepEqual(
            shops.map((shop) => shop.shop_id),
            [STAFF_SHOPS.a.id],
        );
        assert.notInclude(JSON.stringify(res.body()), TEST_TENANT_SLUG);
        assert.equal(shops[0]!.metrics!.orders_30d, 0, "the test shop's orders never leak into another shop");
        assert.equal(shops[0]!.metrics!.awaiting_shipment, 0);
        assert.notEqual(TEST_TENANT_ID, STAFF_SHOPS.a.id);
    });

    test("numbers follow the capability matrix of the member's role", async ({ assert }) => {
        const raw = {
            ordersToday: 1,
            orders30d: 2,
            revenueToday: 3,
            revenue30d: 4,
            series: [4],
            awaiting: 5,
            overdue: 6,
            pendingReviews: 7,
            openReturns: 8,
        };
        for (const role of [...MEMBER_ROLES, "customer" as MemberRole]) {
            const metrics = metricsForRole(role, raw);
            const sales = can(role, "analytics.view");
            const orders = can(role, "orders.manage");
            assert.equal(metrics.revenue_30d, sales ? 4 : null, `${role} revenue`);
            assert.deepEqual(metrics.revenue_series, sales ? [4] : null, `${role} series`);
            assert.equal(metrics.revenue_today, sales ? 3 : null, `${role} revenue today`);
            assert.equal(metrics.awaiting_shipment, orders ? 5 : null, `${role} queue`);
            assert.equal(metrics.pending_reviews, can(role, "catalog.manage") ? 7 : null, `${role} reviews`);
        }
        const none = metricsForRole("customer" as MemberRole, raw);
        assert.isTrue(
            Object.values(none).every((value) => value === null),
            "a role without capabilities sees no number",
        );
    });

    test("is cached per account and refreshed by a membership change", async ({ client, assert }) => {
        const owner = await createMember({ email: OWNER, role: "owner" });
        const token = await staffBearer(owner);
        assert.lengthOf(shopsOf((await client.get(URL).bearerToken(token)).body()), 1);

        await joinShop(OWNER, STAFF_SHOPS.a.id, "staff");
        assert.lengthOf(shopsOf((await client.get(URL).bearerToken(token)).body()), 1, "served from the cache");

        await invalidateAccountView([owner.accountId!]);
        const shops = shopsOf((await client.get(URL).bearerToken(token)).body());
        assert.deepEqual(
            shops.map((shop) => [shop.slug, shop.role]),
            [
                [TEST_TENANT_SLUG, "owner"],
                [STAFF_SHOPS.a.slug, "staff"],
            ],
        );
    });
});
