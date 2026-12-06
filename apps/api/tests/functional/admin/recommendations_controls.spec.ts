import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import Customer from "#models/customer";
import type User from "#models/user";
import { NEIGHBOR_KIND, NEIGHBOR_SOURCE, type NeighborKind, type NeighborSource } from "#services/recs/blend";
import { loadCardHeadlines, readMerchantSettings } from "#services/recs/merchant_controls";
import { relatedProducts } from "#services/recs/related";
import { appRoleBearer, switchToAppRoleConnection } from "#tests/helpers/app_role";
import { makeUser } from "#tests/helpers/members";
import {
    clearRecsFixtures,
    createBrand,
    createCategory,
    createShopProduct,
    ensureOtherTenant,
    inTenant,
    linkCategory,
    OTHER_TENANT_ID,
    seedCart,
    seedOrder,
    seedVisit,
} from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * The merchant's recommendation controls (`docs/recommendations-reference.md`, P1.7): exclusions
 * (products, categories with their descendants, brands), the per-product automatic-suggestions
 * switch, category card headlines and the explain view. Settle-then-persist on the backend: a
 * same-value write changes nothing and writes no audit row.
 */

const BASE = "/api/v1/admin/recommendations";
const admin = () => db.connection("postgres_admin");

async function createUser(role: "owner" | "customer", tag = "controls"): Promise<User> {
    const user = await makeUser({ email: `${role}-recs-${tag}@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "R", countryDefault: "IR" });
    return user;
}

async function storeList(productId: number, kind: NeighborKind, ids: number[], sources: NeighborSource[] | NeighborSource) {
    await admin()
        .table("product_neighbors")
        .insert({
            tenant_id: TEST_TENANT_ID,
            product_id: productId,
            kind: NEIGHBOR_KIND[kind],
            neighbor_ids: ids,
            scores: ids.map((_, index) => 1 - index / 30),
            sources: ids.map((_, index) => NEIGHBOR_SOURCE[Array.isArray(sources) ? sources[index]! : sources]),
            support: 7,
            computed_at: new Date(),
        })
        .onConflict(["tenant_id", "product_id", "kind"])
        .merge();
}

async function products(count: number, tenantId = TEST_TENANT_ID): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < count; i += 1) ids.push(await createShopProduct(tenantId, { regularPrice: 1_000_000 + i * 70_000 }));
    return ids;
}

async function auditRows(action: string): Promise<number> {
    const row = (await admin().from("admin_audit_log").where("action", action).count("* as n").first()) as { n: string };
    return Number(row.n);
}

const similarIds = (productId: number) =>
    inTenant(TEST_TENANT_ID, async () => (await relatedProducts({ productId, kind: "similar", count: 12 })).ids);

test.group("Admin — recommendation controls", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await ensureOtherTenant();
        await cache.clear();
        return cleanup;
    });

    test("every route: unauthenticated → 401, a shopper → 403", async ({ client }) => {
        const shopper = await createUser("customer");
        const routes: Array<["get" | "patch", string]> = [
            ["get", `${BASE}/settings`],
            ["patch", `${BASE}/settings`],
            ["get", `${BASE}/products/1`],
            ["patch", `${BASE}/products/1`],
            ["get", `${BASE}/categories`],
            ["get", `${BASE}/categories/1`],
            ["patch", `${BASE}/categories/1`],
            ["get", `${BASE}/explain/1`],
        ];
        for (const [method, url] of routes) {
            (await client[method](url)).assertStatus(401);
            (await client[method](url).withGuard("api").loginAs(shopper)).assertStatus(403);
        }
    });

    test("exclusions: empty by default, written, a same value is a no-op, and they leave every list", async ({
        client,
        assert,
    }) => {
        const owner = await createUser("owner");
        const [main, a, b, c, d, e, f, g] = await products(8);
        const leaf = await createCategory(TEST_TENANT_ID);
        const child = await createCategory(TEST_TENANT_ID, leaf);
        await linkCategory(TEST_TENANT_ID, child, [b!]);
        const brand = await createBrand(TEST_TENANT_ID, [c!]);
        await storeList(main!, "similar", [a!, b!, c!, d!, e!, f!, g!], "content");
        assert.sameMembers(await similarIds(main!), [a!, b!, c!, d!, e!, f!, g!]);

        const empty = await client.get(`${BASE}/settings`).withGuard("api").loginAs(owner);
        empty.assertStatus(200);
        empty.assertAgainstApiSpec();
        assert.deepInclude(empty.body().data, { excluded_product_ids: [], excluded_category_ids: [], excluded_brand_ids: [] });

        const body = { excluded_product_ids: [a!], excluded_category_ids: [leaf], excluded_brand_ids: [brand] };
        const write = await client.patch(`${BASE}/settings`).withGuard("api").loginAs(owner).json(body);
        write.assertStatus(200);
        write.assertAgainstApiSpec();
        assert.isTrue(write.body().changed);
        assert.deepInclude(write.body().data, body);
        assert.equal(await auditRows("recommendations.exclusions.update"), 1);

        const again = await client
            .patch(`${BASE}/settings`)
            .withGuard("api")
            .loginAs(owner)
            .json({ excluded_product_ids: [a!, a!], excluded_brand_ids: [brand] });
        again.assertStatus(200);
        assert.isFalse(again.body().changed, "the same lists (duplicates folded) write nothing");
        assert.equal(await auditRows("recommendations.exclusions.update"), 1);

        const shown = await similarIds(main!);
        assert.notInclude(shown, a!, "an excluded product");
        assert.notInclude(shown, b!, "a product under an excluded category's child");
        assert.notInclude(shown, c!, "a product of an excluded brand");
        assert.sameMembers(shown, [d!, e!, f!, g!]);
    });

    test("exclusions refuse another shop's ids and validate the shape", async ({ client, assert }) => {
        const owner = await createUser("owner");
        const [foreign] = await products(1, OTHER_TENANT_ID);
        const refused = await client
            .patch(`${BASE}/settings`)
            .withGuard("api")
            .loginAs(owner)
            .json({ excluded_product_ids: [foreign!] });
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].rule, "recs_unknown_ids");
        assert.deepEqual(await inTenant(TEST_TENANT_ID, async () => (await readMerchantSettings()).excluded_product_ids), []);
        (
            await client
                .patch(`${BASE}/settings`)
                .withGuard("api")
                .loginAs(owner)
                .json({ excluded_brand_ids: ["x"] })
        ).assertStatus(422);
    });

    test("automatic suggestions off: the product's lists show only the merchant's picks; on again restores them", async ({
        client,
        assert,
    }) => {
        const owner = await createUser("owner");
        const [main, p1, p2, p3, p4, x1, x2, x3, x4] = await products(9);
        await admin()
            .table("product_upsells")
            .insert(
                [p1, p2, p3, p4].map((id, position) => ({
                    tenant_id: TEST_TENANT_ID,
                    product_id: main,
                    related_product_id: id,
                    position,
                })),
            );
        await storeList(main!, "similar", [x1!, x2!, x3!, x4!], "co_view");

        const before = await client.get(`${BASE}/products/${main}`).withGuard("api").loginAs(owner);
        before.assertStatus(200);
        before.assertAgainstApiSpec();
        assert.deepEqual(before.body().data, {
            product_id: main,
            automatic: true,
            similar_pick_ids: [p1, p2, p3, p4],
            goes_with_pick_ids: [],
        });
        const mixed = await similarIds(main!);
        assert.deepEqual(
            mixed.slice(0, 4),
            [p1!, p2!, p3!, p4!],
            "current picks come first, pinned, even before the nightly run",
        );
        assert.includeMembers(mixed, [x1!, x2!]);

        const off = await client.patch(`${BASE}/products/${main}`).withGuard("api").loginAs(owner).json({ automatic: false });
        off.assertStatus(200);
        off.assertAgainstApiSpec();
        assert.isTrue(off.body().changed);
        assert.isFalse(off.body().data.automatic);
        assert.deepEqual(await similarIds(main!), [p1!, p2!, p3!, p4!]);

        const same = await client.patch(`${BASE}/products/${main}`).withGuard("api").loginAs(owner).json({ automatic: false });
        assert.isFalse(same.body().changed);
        assert.equal(await auditRows("recommendations.product.automatic"), 1);

        await client.patch(`${BASE}/products/${main}`).withGuard("api").loginAs(owner).json({ automatic: true });
        assert.includeMembers(await similarIds(main!), [x1!, x2!]);
    });

    test("a product of another shop is a 404 on every product route", async ({ client }) => {
        const owner = await createUser("owner");
        const [foreign] = await products(1, OTHER_TENANT_ID);
        (await client.get(`${BASE}/products/${foreign}`).withGuard("api").loginAs(owner)).assertStatus(404);
        (
            await client.patch(`${BASE}/products/${foreign}`).withGuard("api").loginAs(owner).json({ automatic: false })
        ).assertStatus(404);
        (await client.get(`${BASE}/explain/${foreign}`).withGuard("api").loginAs(owner)).assertStatus(404);
    });

    test("card headlines: one language at a time, cleared languages fall back, an empty headline is removed", async ({
        client,
        assert,
    }) => {
        const owner = await createUser("owner");
        const category = await createCategory(TEST_TENANT_ID);
        const url = `${BASE}/categories/${category}`;

        const empty = await client.get(url).withGuard("api").loginAs(owner);
        empty.assertStatus(200);
        empty.assertAgainstApiSpec();
        assert.deepEqual(empty.body().data.headline, {});

        const fa = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ headline: { fa: "  آماده برای ورزش  " } });
        fa.assertStatus(200);
        fa.assertAgainstApiSpec();
        assert.deepEqual(fa.body().data.headline, { fa: "آماده برای ورزش" });
        const en = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ headline: { en: "Gear up to get fit" } });
        assert.deepEqual(
            en.body().data.headline,
            { fa: "آماده برای ورزش", en: "Gear up to get fit" },
            "the other language is kept",
        );
        const same = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ headline: { en: "Gear up to get fit" } });
        assert.isFalse(same.body().changed);
        assert.equal(await auditRows("recommendations.category.headline"), 2);

        const list = await client.get(`${BASE}/categories`).withGuard("api").loginAs(owner);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.deepEqual(
            list.body().data.map((row: { category_id: number }) => row.category_id),
            [category],
        );

        await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ headline: { en: null } });
        assert.deepEqual(
            [...(await inTenant(TEST_TENANT_ID, () => loadCardHeadlines([category], "en")))],
            [[category, "آماده برای ورزش"]],
            "English falls back to the Persian headline",
        );
        const cleared = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ headline: { fa: "" } });
        assert.deepEqual(cleared.body().data, {
            category_id: category,
            headline: {},
            price_band: { threshold: null, enabled: true },
            updated_at: null,
        });
        assert.lengthOf(await admin().from("rec_category_settings").where("category_id", category), 0);

        const promise = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ headline: { fa: "تخفیف مخصوص شما" } });
        promise.assertStatus(422);
        assert.equal(promise.body().errors[0].rule, "recs_headline_personal_price");
        const long = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ headline: { fa: "ا".repeat(61) } });
        long.assertStatus(422);
        const foreign = await createCategory(OTHER_TENANT_ID);
        (await client.get(`${BASE}/categories/${foreign}`).withGuard("api").loginAs(owner)).assertStatus(404);
    });

    test("price band per category: a threshold in minor units, the switch, no-op writes, back to defaults", async ({
        client,
        assert,
    }) => {
        const owner = await createUser("owner");
        const category = await createCategory(TEST_TENANT_ID);
        const url = `${BASE}/categories/${category}`;
        const fresh = await client.get(url).withGuard("api").loginAs(owner);
        fresh.assertStatus(200);
        fresh.assertAgainstApiSpec();
        assert.deepEqual(fresh.body().data.price_band, { threshold: null, enabled: true });

        const set = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ price_band: { threshold: 5_000_000 } });
        set.assertStatus(200);
        set.assertAgainstApiSpec();
        assert.isTrue(set.body().changed);
        assert.deepEqual(set.body().data.price_band, { threshold: 5_000_000, enabled: true });
        assert.deepEqual(set.body().data.headline, {}, "a price-band write keeps the headline as it was");

        const same = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ price_band: { threshold: 5_000_000, enabled: true } });
        assert.isFalse(same.body().changed);
        const off = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ price_band: { enabled: false } });
        assert.deepEqual(off.body().data.price_band, { threshold: 5_000_000, enabled: false });
        assert.equal(await auditRows("recommendations.category.price_band"), 2);
        assert.equal(await auditRows("recommendations.category.headline"), 0);

        const list = await client.get(`${BASE}/categories`).withGuard("api").loginAs(owner);
        list.assertAgainstApiSpec();
        assert.deepEqual(list.body().data[0].price_band, { threshold: 5_000_000, enabled: false });

        (
            await client
                .patch(url)
                .withGuard("api")
                .loginAs(owner)
                .json({ price_band: { threshold: 0 } })
        ).assertStatus(422);
        const reset = await client
            .patch(url)
            .withGuard("api")
            .loginAs(owner)
            .json({ price_band: { threshold: null, enabled: true } });
        assert.deepEqual(reset.body().data.price_band, { threshold: null, enabled: true });
        assert.lengthOf(await admin().from("rec_category_settings").where("category_id", category), 0, "only defaults: no row");
    });

    test("explain: sources, scores, the people behind each pair, and why an item is hidden", async ({ client, assert }) => {
        const owner = await createUser("owner");
        const [main, pick, viewed, excluded, soldOut, content, gone, extra1, extra2] = await products(9);
        await admin()
            .table("product_upsells")
            .insert({ tenant_id: TEST_TENANT_ID, product_id: main, related_product_id: pick, position: 0 });
        await storeList(
            main!,
            "similar",
            [viewed!, excluded!, soldOut!, content!, gone!, extra1!, extra2!],
            ["co_view", "co_view", "content", "content", "content", "content", "content"],
        );
        await admin().from("products").where("id", soldOut!).update({ stock_status: "outofstock" });
        await admin().from("products").where("id", gone!).update({ deleted_at: new Date() });
        for (const visitor of ["e1", "e2", "e3"]) await seedVisit(visitor, [main!, viewed!]);
        await seedVisit("e4", [main!, excluded!]);
        await seedCart("recs-explain-cart", [main!, content!]);
        await seedOrder({ lines: [{ productId: main! }, { productId: content! }], phone: "09120000001" });
        await seedOrder({ lines: [{ productId: main! }, { productId: content! }], phone: "09120000002" });
        await seedOrder({ lines: [{ productId: main! }, { productId: content! }], phone: "09120000002", staff: true });
        await client
            .patch(`${BASE}/settings`)
            .withGuard("api")
            .loginAs(owner)
            .json({ excluded_product_ids: [excluded!] });

        const response = await client.get(`${BASE}/explain/${main}`).withGuard("api").loginAs(owner);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isTrue(data.automatic);
        assert.isNull(data.excluded);
        assert.equal(data.support, 7);
        assert.deepInclude(data.gates, { co_view_people: 3, co_cart_people: 3, co_buy_buyers: 2 });
        const similar = data.lists.find((list: { kind: string }) => list.kind === "similar");
        const byId = new Map(similar.items.map((item: { product_id: number }) => [item.product_id, item]));
        assert.deepInclude(byId.get(pick), { source: "picked", status: "shown", shown_position: 1, stored_position: null });
        assert.deepInclude(byId.get(viewed), { source: "co_view", status: "shown", stored_position: 1 });
        assert.deepEqual((byId.get(viewed) as { evidence: unknown }).evidence, { co_view: 3, co_cart: 0, co_buy: 0 });
        assert.deepInclude(byId.get(excluded), { status: "excluded_product" });
        assert.equal((byId.get(excluded) as { evidence: { co_view: number } }).evidence.co_view, 1);
        assert.deepInclude(byId.get(soldOut), { status: "not_showable" });
        assert.deepInclude(byId.get(gone), { status: "missing" });
        assert.deepEqual(
            (byId.get(content) as { evidence: unknown }).evidence,
            { co_view: 0, co_cart: 1, co_buy: 2 },
            "distinct buyers by phone; the staff order never counts",
        );
        const alsoViewed = data.lists.find((list: { kind: string }) => list.kind === "also_viewed");
        assert.deepEqual(alsoViewed.shown, { kind: "similar", source: "list" }, "fewer than 4 co-views hand over to similar");
    });

    test("RLS under raayti_app: the controls read and write only the request's shop", async ({ client, assert }) => {
        const owner = await createUser("owner");
        const [mine] = await products(1);
        await admin()
            .table("rec_settings")
            .insert({ tenant_id: OTHER_TENANT_ID, excluded_product_ids: [999] });
        const bearer = await appRoleBearer(owner);
        const restore = await switchToAppRoleConnection();
        try {
            const read = await client.get(`${BASE}/settings`).bearerToken(bearer);
            read.assertStatus(200);
            assert.deepEqual(read.body().data.excluded_product_ids, [], "the other shop's row is invisible");
            const write = await client
                .patch(`${BASE}/settings`)
                .bearerToken(bearer)
                .json({ excluded_product_ids: [mine!] });
            write.assertStatus(200);
            (await client.patch(`${BASE}/products/${mine}`).bearerToken(bearer).json({ automatic: false })).assertStatus(200);
            (await client.get(`${BASE}/explain/${mine}`).bearerToken(bearer)).assertStatus(200);
        } finally {
            await restore();
        }
        const rows = await admin().from("rec_settings").orderBy("tenant_id").select("tenant_id", "excluded_product_ids");
        assert.deepEqual(
            rows.map((row) => [Number(row.tenant_id), (row.excluded_product_ids as Array<string | number>).map(Number)]),
            [
                [TEST_TENANT_ID, [mine!]],
                [OTHER_TENANT_ID, [999]],
            ],
        );
    });
});
