import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { recordSearch } from "#services/recs/search_terms";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, inTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * The shop's search terms (`docs/recommendations.md` §3.4 W14, §5.2, §5.5; P2.3): `GET /products?search=`
 * counts its folded query per day (first page only, never personal data) and `GET /storefront/search-terms`
 * suggests the terms searched 5+ times on 3+ distinct days in 30 days whose latest day found every word.
 */

const TERMS = "/api/v1/storefront/search-terms";
/** Searches spread over three shop days (breadth: a term needs 3+ distinct days to be suggested). */
const spread = (i: number) => new Date(Date.now() - (i % 3) * 86_400_000);
const admin = () => db.connection("postgres_admin");

async function stored(tenantId = TEST_TENANT_ID) {
    return (await admin().from("search_terms_daily").where("tenant_id", tenantId).orderBy("term")) as Array<{
        term: string;
        searches: number;
        zero_results: number;
    }>;
}

test.group("Recs — search terms (W14)", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await ensureOtherTenant();
        await cache.clear();
        return cleanup;
    });

    test("a search counts once per first page, folded; phone numbers and emails are never stored", async ({ client, assert }) => {
        await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000, name: "گوشی سامسونگ" });
        (await client.get("/api/v1/products").qs({ search: "سامسونگ" })).assertStatus(200);
        (await client.get("/api/v1/products").qs({ search: "سامسونگ", page: 2 })).assertStatus(200);
        (await client.get("/api/v1/products").qs({ search: "  سامسونگ " })).assertStatus(200);
        (await client.get("/api/v1/products").qs({ search: "۰۹۱۲۱۲۳۴۵۶۷" })).assertStatus(200);
        (await client.get("/api/v1/products").qs({ search: "me@example.com" })).assertStatus(200);
        (await client.get("/api/v1/products").qs({ search: "آیفون" })).assertStatus(200);
        const rows = await stored();
        assert.deepEqual(
            rows.map((row) => [row.term, Number(row.searches), Number(row.zero_results)]),
            [
                ["آیفون", 1, 1],
                ["سامسونگ", 2, 0],
            ],
        );
    });

    test("suggestions: 5+ searches in 30 days whose latest day found results, most searched first, cached", async ({
        client,
        assert,
    }) => {
        await inTenant(TEST_TENANT_ID, async () => {
            for (let i = 0; i < 7; i += 1) await recordSearch("کفش", ["کفش"], spread(i));
            for (let i = 0; i < 5; i += 1) await recordSearch("کیف", ["کیف"], spread(i));
            for (let i = 0; i < 4; i += 1) await recordSearch("ساعت", ["ساعت"], spread(i));
            for (let i = 0; i < 9; i += 1) await recordSearch("پیراهن", [], spread(i));
        });
        await inTenant(OTHER_TENANT_ID, async () => {
            for (let i = 0; i < 20; i += 1) await recordSearch("لپتاپ", ["لپتاپ"], spread(i));
        });
        const response = await client.get(TERMS).qs({ limit: 5 });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(response.body().data, [
            { term: "کفش", searches: 7 },
            { term: "کیف", searches: 5 },
        ]);

        await inTenant(TEST_TENANT_ID, async () => {
            for (let i = 0; i < 5; i += 1) await recordSearch("ساعت", ["ساعت"], spread(i));
        });
        const cached = await client.get(TERMS).qs({ limit: 5 });
        assert.lengthOf(cached.body().data, 2, "an hour-long aggregate: the cached answer stands");
        await cache.clear();
        const fresh = await client.get(TERMS).qs({ limit: 5 });
        assert.deepEqual(
            fresh.body().data.map((row: { term: string }) => row.term),
            ["ساعت", "کفش", "کیف"],
        );
        (await client.get(TERMS).qs({ limit: 50 })).assertStatus(422);
    });

    test("one client's burst on one day never plants a chip; partial matches are not 'found'", async ({ client, assert }) => {
        await inTenant(TEST_TENANT_ID, async () => {
            for (let i = 0; i < 50; i += 1) await recordSearch("پیام تبلیغاتی", ["پیام تبلیغاتی"]);
            for (let i = 0; i < 9; i += 1) await recordSearch("سامسونگ اسپم", ["گوشی سامسونگ"], spread(i));
            for (let i = 0; i < 6; i += 1) await recordSearch("سامسونگ", ["گوشی سامسونگ"], spread(i));
        });
        const rows = await stored();
        assert.deepInclude(
            rows.map((row) => [row.term, Number(row.zero_results)]),
            ["سامسونگ اسپم", 3],
            "the engine's fallback to the first word is not a hit",
        );
        const response = await client.get(TERMS).qs({ limit: 8 });
        response.assertStatus(200);
        assert.deepEqual(
            response.body().data.map((row: { term: string }) => row.term),
            ["سامسونگ"],
        );
    });

    test("RLS: under raayti_app a shop reads and writes only its own terms", async ({ assert }) => {
        await inTenant(OTHER_TENANT_ID, async () => {
            for (let i = 0; i < 6; i += 1) await recordSearch("لپتاپ", ["لپتاپ"], spread(i));
        });
        const restore = await switchToAppRoleConnection();
        try {
            const seen = await inTenant(TEST_TENANT_ID, async () => {
                await recordSearch("کفش", ["کفش"]);
                const { loadPopularTerms } = await import("#services/recs/search_terms");
                return loadPopularTerms(10);
            });
            assert.deepEqual(seen, []);
        } finally {
            await restore();
        }
        assert.deepEqual(
            (await stored()).map((row) => row.term),
            ["کفش"],
        );
        assert.deepEqual(
            [...new Set((await stored(OTHER_TENANT_ID)).map((row) => row.term))],
            ["لپتاپ"],
        );
    });

    test("retention: terms older than 13 months are pruned", async ({ assert }) => {
        const { pruneShopRecs } = await import("#services/recs/jobs");
        await admin()
            .table("search_terms_daily")
            .insert([
                { tenant_id: TEST_TENANT_ID, day: "2025-01-01", term: "قدیمی", searches: 3, zero_results: 0 },
                { tenant_id: TEST_TENANT_ID, day: "2026-11-30", term: "تازه", searches: 3, zero_results: 0 },
            ]);
        const result = await inTenant(TEST_TENANT_ID, () => pruneShopRecs(new Date("2026-12-04T10:00:00Z")));
        assert.equal(result.searchTerms, 1);
        assert.deepEqual(
            (await stored()).map((row) => row.term),
            ["تازه"],
        );
    });
});
