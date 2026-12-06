import cache from "@adonisjs/cache/services/main";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Customer from "#models/customer";
import type User from "#models/user";
import { AUDIENCE_TZ } from "#services/audience/rollup";
import { CacheTags } from "#services/cache_keys";
import { recordSearch } from "#services/recs/search_terms";
import { makeUser } from "#tests/helpers/members";
import { clearRecsFixtures, ensureOtherTenant, inTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * Analytics → Recommendations: the shop's most searched terms (`docs/recommendations-reference.md`, P2.3).
 * Aggregates only; cached per window under `adminRecs` (busted by the rollup), `?fresh=1` recomputes.
 */

const URL = "/api/v1/admin/reports/recommendations/search-terms";
const today = () => DateTime.now().setZone(AUDIENCE_TZ).toISODate()!;
const query = () => ({ date_from: DateTime.now().setZone(AUDIENCE_TZ).minus({ days: 29 }).toISODate()!, date_to: today() });

async function createUser(role: "owner" | "customer"): Promise<User> {
    const user = await makeUser({ email: `${role}-recs-terms@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "R", countryDefault: "IR" });
    return user;
}

async function searches(term: string, times: number, found = true, tenantId = TEST_TENANT_ID) {
    await inTenant(tenantId, async () => {
        for (let i = 0; i < times; i += 1) await recordSearch(term, found ? [term] : []);
    });
}

test.group("Admin — Analytics → Recommendations: most searched terms", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await ensureOtherTenant();
        await cache.clear();
        return cleanup;
    });

    test("unauthenticated → 401, a shopper → 403, a bad window → 422", async ({ client }) => {
        (await client.get(URL).qs(query())).assertStatus(401);
        (
            await client
                .get(URL)
                .qs(query())
                .withGuard("api")
                .loginAs(await createUser("customer"))
        ).assertStatus(403);
        const owner = await createUser("owner");
        (await client.get(URL).qs({ date_from: "x", date_to: "y" }).withGuard("api").loginAs(owner)).assertStatus(422);
    });

    test("the window's terms, most searched first, with their zero-result counts; never another shop's", async ({
        client,
        assert,
    }) => {
        await searches("کفش", 4);
        await searches("کفش", 1, false);
        await searches("پیراهن", 2, false);
        await searches("لپتاپ", 9, true, OTHER_TENANT_ID);
        const owner = await createUser("owner");
        const response = await client.get(URL).qs(query()).withGuard("api").loginAs(owner);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.deepEqual(body.totals, { searches: 7, zero_results: 3, terms: 2 });
        assert.deepEqual(
            body.data.map((row: { term: string; searches: number; zero_results: number }) => [
                row.term,
                row.searches,
                row.zero_results,
            ]),
            [
                ["کفش", 5, 1],
                ["پیراهن", 2, 2],
            ],
        );
        assert.equal(body.data[0].last_day, today());
    });

    test("cache: cold miss fills, warm hit stands, the recommendations tag busts it, ?fresh=1 recomputes", async ({
        client,
        assert,
    }) => {
        const owner = await createUser("owner");
        await searches("کفش", 2);
        const cold = await client.get(URL).qs(query()).withGuard("api").loginAs(owner);
        cold.assertStatus(200);
        cold.assertAgainstApiSpec();
        assert.equal(cold.body().totals.searches, 2);

        await searches("کفش", 3);
        const warm = await client.get(URL).qs(query()).withGuard("api").loginAs(owner);
        assert.equal(warm.body().totals.searches, 2, "a warm hit does not re-query");
        assert.equal(warm.body().generated_at, cold.body().generated_at);

        /** What the `recs-rollup` schedule does for every shop it touched. */
        await cache.deleteByTag({ tags: [CacheTags.adminRecs(TEST_TENANT_ID)] });
        const busted = await client.get(URL).qs(query()).withGuard("api").loginAs(owner);
        busted.assertStatus(200);
        busted.assertAgainstApiSpec();
        assert.equal(busted.body().totals.searches, 5, "after the tag bust the answer is fresh");

        await searches("کیف", 1);
        const forced = await client
            .get(URL)
            .qs({ ...query(), fresh: 1 })
            .withGuard("api")
            .loginAs(owner);
        assert.equal(forced.body().totals.searches, 6);
    });
});
