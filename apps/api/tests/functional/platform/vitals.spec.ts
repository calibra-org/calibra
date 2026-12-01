import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { AUDIENCE_TZ, rollupAudience } from "#services/audience/rollup";
import { resetVitalsRateCache } from "#services/audience/vitals_ingest";
import { clearAudience, seedVitals } from "#tests/helpers/audience";
import { operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

const FLEET = "/api/v1/platform/infrastructure/vitals";
const tehran = () => DateTime.now().setZone(AUDIENCE_TZ);
const noon = (n = 0) => tehran().startOf("day").minus({ days: n }).set({ hour: 12 }).toJSDate();

test.group("Platform: real-user speed", (group) => {
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await clearAudience();
        resetVitalsRateCache();
    });

    test("both endpoints require a platform token", async ({ client }) => {
        (await client.get(FLEET)).assertStatus(401);
        (await client.get("/api/v1/platform/tenants/1/vitals")).assertStatus(401);
    });

    test("a missing shop is 404 and a bad range 422", async ({ client }) => {
        const pat = await operatorToken(client);
        (await client.get("/api/v1/platform/tenants/999999999/vitals").header("Authorization", `Bearer ${pat}`)).assertStatus(
            404,
        );
        const shop = await provisionShop(client, pat, uid());
        (
            await client.get(`/api/v1/platform/tenants/${shop.id}/vitals?range=1y`).header("Authorization", `Bearer ${pat}`)
        ).assertStatus(422);
    });

    test("one shop's Speed tab reads only that shop's samples", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const fast = await provisionShop(client, pat, uid());
        const slow = await provisionShop(client, pat, uid());
        await seedVitals([
            { tenantId: fast.id, metric: "LCP", value: 1200, occurredAt: noon(1) },
            { tenantId: slow.id, metric: "LCP", value: 5000, rating: "poor", occurredAt: noon(1) },
            { tenantId: slow.id, metric: "LCP", value: 6000, rating: "poor", occurredAt: noon(1) },
        ]);
        await rollupAudience(tehran().minus({ days: 3 }).toISODate()!, tehran().toISODate()!);

        const res = await client
            .get(`/api/v1/platform/tenants/${fast.id}/vitals?range=7d`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.range, "7d");
        assert.lengthOf(data.intervals, 7);
        const lcp = data.metrics.find((m: { metric: string }) => m.metric === "LCP");
        assert.equal(lcp.samples, 1);
        assert.equal(lcp.p75, 1200);
        assert.equal(lcp.rating, "good");
    });

    test("the fleet lists each shop's Core Web Vitals this week against last week", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid());
        const idle = await provisionShop(client, pat, uid());
        await seedVitals([
            { tenantId: shop.id, metric: "LCP", value: 3000, rating: "ni", occurredAt: noon(1) },
            { tenantId: shop.id, metric: "LCP", value: 2000, rating: "good", occurredAt: noon(9) },
            { tenantId: shop.id, metric: "INP", value: 150, rating: "good", occurredAt: noon(1) },
        ]);
        await rollupAudience(tehran().minus({ days: 14 }).toISODate()!, tehran().toISODate()!);

        const res = await client.get(`${FLEET}?days=7`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.days, 7);
        assert.isUndefined(data.items.find((i: { tenant_id: number }) => i.tenant_id === idle.id));
        const row = data.items.find((i: { tenant_id: number }) => i.tenant_id === shop.id);
        assert.equal(row.views, 1);
        assert.deepEqual(row.metrics, [
            { metric: "LCP", p75: 3000, rating: "ni", previous_p75: 2000 },
            { metric: "INP", p75: 150, rating: "good", previous_p75: null },
            { metric: "CLS", p75: null, rating: null, previous_p75: null },
        ]);
    });
});
