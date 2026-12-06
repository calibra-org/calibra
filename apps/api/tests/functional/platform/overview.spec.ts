import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import Order from "#models/order";
import PaymentGateway from "#models/payment_gateway";
import { resetPhase05 } from "#tests/helpers/orders";
import { operatorToken, resetPlatformFixtures } from "#tests/helpers/platform";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * `GET /overview` additions: the server-side `revenue_series` (C9) — 14 dense Tehran days per
 * currency, replacing the client summing page 1 of the shop list.
 */
test.group("Platform overview", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await resetPlatformFixtures();
    });

    test("revenue_series is zero-filled to 14 days per currency and carries today's GMV", async ({ client, assert }) => {
        const gateway = await PaymentGateway.firstOrCreate({ code: "cod" }, { code: "cod", enabled: true });
        await Order.create({
            tenantId: TEST_TENANT_ID,
            orderNumber: 990_001,
            status: OrderStatus.Processing,
            customerId: null,
            currency: "IRR",
            currencyDisplay: "IRT",
            pricesIncludeTax: true,
            createdVia: "checkout",
            paymentGatewayIdSnapshot: Number(gateway.id),
            paymentMethodCodeSnapshot: "cod",
            paymentMethodTitleSnapshot: "cod",
            itemsTotal: 70_000,
            grandTotal: 70_000,
        });

        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/overview").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();

        const series = res.body().data.revenue_series as Array<{
            currency_code: string;
            points: { day: string; amount: number }[];
        }>;
        const irr = series.find((s) => s.currency_code === "IRR");
        assert.exists(irr);
        assert.lengthOf(irr!.points, 14);
        const days = irr!.points.map((p) => p.day);
        assert.deepEqual([...days].sort(), days);
        assert.equal(new Set(days).size, 14);
        assert.equal(irr!.points[13].amount, 70_000);
        assert.equal(
            irr!.points.slice(0, 13).reduce((sum, p) => sum + p.amount, 0),
            0,
        );
    });

    test("revenue_series is empty when the fleet has no counted orders", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/overview").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data.revenue_series, []);
    });

    test("tenant detail reports orders this month, owners and members", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get(`/api/v1/platform/tenants/${TEST_TENANT_ID}`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.properties(res.body().data.usage, ["orders_this_month", "owners", "members"]);
        assert.isAtLeast(res.body().data.usage.members, res.body().data.usage.owners);
    });
});
