import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import RecsStatsJob from "#jobs/recs_stats_job";
import { NEIGHBOR_KIND, NEIGHBOR_SOURCE } from "#services/recs/blend";
import { refreshContentLists } from "#services/recs/content_refresh";
import { evaluate, loadEvalData } from "#services/recs/eval";
import { relatedProducts } from "#services/recs/related";
import { runShopNeighborsFor } from "#services/recs/runner";
import { storefrontKindsByTenant } from "#services/storefront_revalidate/tags";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import { resetPhase05 } from "#tests/helpers/orders";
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

const DAY = 86_400_000;

interface StoredList {
    ids: number[];
    sources: number[];
}

async function storedList(productId: number, kind: keyof typeof NEIGHBOR_KIND): Promise<StoredList | null> {
    const row = await db
        .connection("postgres_admin")
        .from("product_neighbors")
        .where({ product_id: productId, kind: NEIGHBOR_KIND[kind] })
        .first();
    if (!row) return null;
    return { ids: (row.neighbor_ids as Array<string | number>).map(Number), sources: (row.sources as number[]).map(Number) };
}

/**
 * A small synthetic shop: phones (leaf 11) and accessories (leaf 21) under one root; noise visits so
 * the significance test has a baseline.
 */
async function phoneShop(tenantId: number = TEST_TENANT_ID, noiseAt?: Date) {
    const root = await createCategory(tenantId);
    const phones = await createCategory(tenantId, root);
    const accessories = await createCategory(tenantId, root);
    const a55 = await createShopProduct(tenantId, {
        regularPrice: 30_000_000,
        name: "گوشی سامسونگ گلکسی A55 256 گیگ",
        enName: "Samsung Galaxy A55 256GB phone",
    });
    const a35 = await createShopProduct(tenantId, {
        regularPrice: 22_000_000,
        name: "گوشی سامسونگ گلکسی A35 128 گیگ",
        enName: "Samsung Galaxy A35 128GB phone",
    });
    const a15 = await createShopProduct(tenantId, {
        regularPrice: 12_000_000,
        name: "گوشی سامسونگ گلکسی A15 128 گیگ",
        enName: "Samsung Galaxy A15 128GB phone",
    });
    const case55 = await createShopProduct(tenantId, {
        regularPrice: 400_000,
        name: "قاب سیلیکونی ژله‌ای",
        enName: "Silicone jelly case",
    });
    const charger = await createShopProduct(tenantId, {
        regularPrice: 900_000,
        name: "شارژر سریع ۲۵ وات",
        enName: "25W fast charger",
    });
    const cable = await createShopProduct(tenantId, {
        regularPrice: 300_000,
        name: "کابل تایپ سی یک متری",
        enName: "USB-C cable 1m",
    });
    const noise: number[] = [];
    for (let i = 0; i < 12; i += 1)
        noise.push(
            await createShopProduct(tenantId, {
                regularPrice: 500_000 + i * 10_000,
                name: `کالای متفرقه ${i}`,
                enName: `Misc item ${i}`,
            }),
        );
    await linkCategory(tenantId, phones, [a55, a35, a15]);
    await createBrand(tenantId, [a55, a35, a15]);
    await linkCategory(tenantId, accessories, [case55, charger, cable]);
    for (let i = 0; i < 60; i += 1) {
        await seedVisit(`noise-${tenantId}-${i}`, [noise[i % noise.length]!, noise[(i * 7 + 3) % noise.length]!], {
            tenantId,
            at: noiseAt,
        });
    }
    return { root, phones, accessories, a55, a35, a15, case55, charger, cable, noise };
}

test.group("Recs — neighbour lists (recs-neighbors, §4.4–§4.6)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await ensureOtherTenant();
    });
    group.each.teardown(async () => {
        await clearRecsFixtures();
    });

    test("co-views by 4 distinct visitors become neighbours; one visitor repeating a pair never does", async ({ assert }) => {
        const shop = await phoneShop();
        for (const visitor of ["v1", "v2", "v3", "v4"]) await seedVisit(visitor, [shop.a55, shop.a35]);
        for (let r = 0; r < 8; r += 1) await seedVisit("owner-testing", [shop.a55, shop.a15]);

        const result = await runShopNeighborsFor(TEST_TENANT_ID);
        assert.isFalse(result.skipped);
        assert.isAtLeast(result.pairs.co_view, 1);

        const similar = await storedList(shop.a55, "similar");
        assert.isNotNull(similar);
        const index = similar!.ids.indexOf(shop.a35);
        assert.equal(index, 0, "the co-viewed alternative leads the similar list");
        assert.equal(similar!.sources[index], NEIGHBOR_SOURCE.co_view);
        /** a15 is only content-similar: the single visitor's repeats never made it behavioural. */
        const a15 = similar!.ids.indexOf(shop.a15);
        assert.isAbove(a15, -1);
        assert.equal(similar!.sources[a15], NEIGHBOR_SOURCE.content);
        assert.isNull(await storedList(shop.a55, "also_viewed"), "one gated neighbour is below the also-viewed minimum");
    });

    test("co-purchases by two buyers make 'goes with'; alternatives stay out of it", async ({ assert }) => {
        const shop = await phoneShop();
        for (const phone of ["09120000001", "09120000002"]) {
            await seedOrder({ lines: [{ productId: shop.a55 }, { productId: shop.charger }, { productId: shop.a35 }], phone });
        }
        for (let i = 0; i < 60; i += 1) {
            await seedOrder({
                lines: [{ productId: shop.noise[i % 12]! }, { productId: shop.noise[(i + 5) % 12]! }],
                phone: `0913${String(1_000_000 + i)}`,
            });
        }
        await seedOrder({ lines: [{ productId: shop.a55 }, { productId: shop.cable }], phone: "09120000009" });
        await seedOrder({ lines: [{ productId: shop.a55 }, { productId: shop.cable }], phone: "09120000009" });

        await runShopNeighborsFor(TEST_TENANT_ID);
        const goes = await storedList(shop.a55, "goes_with");
        assert.isNotNull(goes);
        assert.include(goes!.ids, shop.charger);
        assert.equal(goes!.sources[goes!.ids.indexOf(shop.charger)], NEIGHBOR_SOURCE.co_buy);
        assert.notInclude(goes!.ids, shop.a35, "a co-bought alternative is not a complement");
        assert.notInclude(goes!.ids, shop.cable, "one buyer's two orders are one buyer");
    });

    test("staff orders, deleted orders and synthetic visits never count", async ({ assert }) => {
        const shop = await phoneShop();
        for (const phone of ["09120000001", "09120000002"]) {
            await seedOrder({ lines: [{ productId: shop.a55 }, { productId: shop.charger }], phone, staff: true });
            await seedOrder({ lines: [{ productId: shop.a55 }, { productId: shop.cable }], phone, deleted: true });
        }
        for (const visitor of ["s1", "s2", "s3", "s4"])
            await seedVisit(visitor, [shop.case55, shop.charger], { synthetic: true });
        await runShopNeighborsFor(TEST_TENANT_ID);
        assert.isNull(await storedList(shop.a55, "goes_with"));
        const similar = await storedList(shop.case55, "similar");
        assert.isFalse((similar?.sources ?? []).includes(NEIGHBOR_SOURCE.co_view));
    });

    test("carts feed 'goes with' after co-buy; merchant picks lead and survive an exclusion", async ({ assert }) => {
        const shop = await phoneShop();
        for (const owner of ["c1", "c2", "c3"]) await seedCart(owner, [shop.a35, shop.case55]);
        for (let i = 0; i < 20; i += 1) await seedCart(`n${i}`, [shop.noise[i % 12]!, shop.noise[(i + 3) % 12]!]);
        await db.connection("postgres_admin").table("product_cross_sells").insert({
            tenant_id: TEST_TENANT_ID,
            product_id: shop.a35,
            related_product_id: shop.cable,
            position: 0,
        });
        await db
            .connection("postgres_admin")
            .table("rec_settings")
            .insert({
                tenant_id: TEST_TENANT_ID,
                excluded_product_ids: [shop.cable],
            });
        await runShopNeighborsFor(TEST_TENANT_ID);
        const goes = await storedList(shop.a35, "goes_with");
        assert.deepEqual(goes?.ids.slice(0, 2), [shop.cable, shop.case55]);
        assert.deepEqual(goes?.sources.slice(0, 2), [NEIGHBOR_SOURCE.picked, NEIGHBOR_SOURCE.co_cart]);
    });

    test("unchanged inputs skip the run; --force rewrites nothing that did not change on screen", async ({ assert }) => {
        const shop = await phoneShop();
        for (const visitor of ["v1", "v2", "v3", "v4"]) await seedVisit(visitor, [shop.a55, shop.a35]);
        const first = await runShopNeighborsFor(TEST_TENANT_ID);
        assert.isAbove(first.listsWritten, 0);
        const second = await runShopNeighborsFor(TEST_TENANT_ID);
        assert.isTrue(second.skipped);
        const forced = await runShopNeighborsFor(TEST_TENANT_ID, new Date(), { force: true });
        assert.isFalse(forced.skipped);
        assert.equal(forced.listsWritten, 0);
        assert.equal(forced.productsChanged, 0);
        const state = await db.connection("postgres_admin").from("rec_shop_state").where("tenant_id", TEST_TENANT_ID).first();
        assert.isAbove(Number(state?.counts?.neighbors?.products_with_lists ?? 0), 0);
    });

    test("an unpublished product loses its place in every list", async ({ assert }) => {
        const shop = await phoneShop();
        await runShopNeighborsFor(TEST_TENANT_ID);
        assert.include((await storedList(shop.a55, "similar"))!.ids, shop.a35);
        await db.connection("postgres_admin").from("products").where("id", shop.a35).update({ status: "draft" });
        await runShopNeighborsFor(TEST_TENANT_ID);
        assert.notInclude((await storedList(shop.a55, "similar"))!.ids, shop.a35);
        assert.isNull(await storedList(shop.a35, "similar"), "a draft has no lists of its own");
    });

    test("two-tenant isolation under the raayti_app role: each run sees and writes only its shop", async ({ assert }) => {
        const mine = await phoneShop(TEST_TENANT_ID);
        const theirs = await phoneShop(OTHER_TENANT_ID);
        for (const visitor of ["v1", "v2", "v3", "v4"]) {
            await seedVisit(`${visitor}`, [mine.a55, mine.a35]);
            await seedVisit(`${visitor}`, [theirs.a55, theirs.a15], { tenantId: OTHER_TENANT_ID });
        }
        const restore = await switchToAppRoleConnection();
        try {
            await runShopNeighborsFor(TEST_TENANT_ID);
            const visible = await inTenant(
                OTHER_TENANT_ID,
                async () => (await db.connection().from("product_neighbors").count("* as n").first()) as { n: string },
            );
            assert.equal(Number(visible.n), 0, "nothing was written for the other shop");
            await runShopNeighborsFor(OTHER_TENANT_ID);
        } finally {
            await restore();
        }
        const rows = await db
            .connection("postgres_admin")
            .from("product_neighbors")
            .select("tenant_id", "product_id", "neighbor_ids");
        const productTenant = new Map<number, number>();
        for (const id of Object.values(mine)) productTenant.set(Number(id), TEST_TENANT_ID);
        for (const id of [theirs.a55, theirs.a35, theirs.a15, theirs.case55, theirs.charger, theirs.cable, ...theirs.noise]) {
            productTenant.set(id, OTHER_TENANT_ID);
        }
        for (const row of rows) {
            for (const neighbor of row.neighbor_ids as Array<string | number>) {
                const owner = productTenant.get(Number(neighbor));
                if (owner !== undefined) assert.equal(owner, Number(row.tenant_id), "a list never names another shop's product");
            }
        }
        const theirSimilar = await storedList(theirs.a55, "similar");
        assert.equal(theirSimilar?.ids[0], theirs.a15, "each shop's behaviour drives only its own lists");
    });

    test("the nightly job runs stats then neighbours (sync queue)", async ({ assert }) => {
        const shop = await phoneShop();
        for (const visitor of ["v1", "v2", "v3", "v4"]) await seedVisit(visitor, [shop.a55, shop.a35]);
        await RecsStatsJob.dispatch({ tenantId: String(TEST_TENANT_ID) });
        assert.isNotNull(await storedList(shop.a55, "similar"));
        const stats = await db.connection("postgres_admin").from("product_stats").where("product_id", shop.a55).first();
        assert.isNotNull(stats);
    });

    test("neighbour busts map to the storefront's recs tags", ({ assert }) => {
        const kinds = storefrontKindsByTenant([`t${TEST_TENANT_ID}:recs:product:12`, `t${TEST_TENANT_ID}:recs:all`]);
        assert.sameMembers([...(kinds.get(String(TEST_TENANT_ID)) ?? [])], ["recs:12", "recs"]);
    });
});

test.group("Recs — serving related items with fallbacks (§4.9, §4.10)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await ensureOtherTenant();
    });
    group.each.teardown(async () => {
        await clearRecsFixtures();
    });

    test("cold start: no list yet → same category by popularity; goes-with hides instead of padding", async ({ assert }) => {
        const category = await createCategory(TEST_TENANT_ID);
        const ids: number[] = [];
        for (let i = 0; i < 6; i += 1) ids.push(await createShopProduct(TEST_TENANT_ID, { regularPrice: 1_000_000 + i * 1_000 }));
        await linkCategory(TEST_TENANT_ID, category, ids);
        const similar = await inTenant(TEST_TENANT_ID, () => relatedProducts({ productId: ids[0]!, kind: "similar", count: 4 }));
        assert.equal(similar.source, "fallback");
        assert.lengthOf(similar.ids, 4);
        assert.notInclude(similar.ids, ids[0]);
        const goes = await inTenant(TEST_TENANT_ID, () => relatedProducts({ productId: ids[0]!, kind: "goes_with", count: 4 }));
        assert.deepEqual(goes, { ids: [], kind: "goes_with", source: "none", sources: [] });
        const lonely = await createShopProduct(TEST_TENANT_ID, { regularPrice: 5_000 });
        const none = await inTenant(TEST_TENANT_ID, () => relatedProducts({ productId: lonely, kind: "similar", count: 4 }));
        assert.equal(none.source, "none");
    });

    test("a stored list is re-ranked at read time: exclusions, cart, and W2 handing over to W1", async ({ assert }) => {
        const shop = await phoneShop();
        await runShopNeighborsFor(TEST_TENANT_ID);
        const before = await inTenant(TEST_TENANT_ID, () =>
            relatedProducts({ productId: shop.a55, kind: "similar", count: 2, minCount: 1 }),
        );
        assert.equal(before.source, "list");
        assert.include(before.ids, shop.a35);

        await db
            .connection("postgres_admin")
            .table("rec_settings")
            .insert({ tenant_id: TEST_TENANT_ID, excluded_product_ids: [shop.a35] });
        const after = await inTenant(TEST_TENANT_ID, () =>
            relatedProducts({ productId: shop.a55, kind: "similar", count: 2, minCount: 1, cart: new Set([shop.a15]) }),
        );
        assert.notInclude(after.ids, shop.a35);
        assert.notInclude(after.ids, shop.a15);

        const handover = await inTenant(TEST_TENANT_ID, () =>
            relatedProducts({ productId: shop.a55, kind: "also_viewed", count: 4, minCount: 1 }),
        );
        assert.equal(handover.kind, "similar", "too few also-viewed neighbours: W1's list under W1's title");
    });
});

test.group("Recs — recs-content on save and the offline harness", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await clearRecsFixtures();
        await ensureOtherTenant();
    });
    group.each.teardown(async () => {
        await clearRecsFixtures();
    });

    test("a new product gets a content list; a behavioural list is left to the nightly run", async ({ assert }) => {
        const shop = await phoneShop();
        for (const visitor of ["v1", "v2", "v3", "v4"]) await seedVisit(visitor, [shop.a55, shop.a35]);
        await runShopNeighborsFor(TEST_TENANT_ID);
        const fresh = await createShopProduct(TEST_TENANT_ID, {
            regularPrice: 25_000_000,
            name: "گوشی سامسونگ گلکسی A56 256 گیگ",
            enName: "Samsung Galaxy A56 256GB phone",
        });
        await linkCategory(TEST_TENANT_ID, shop.phones, [fresh]);
        const before = await storedList(shop.a55, "similar");

        const written = await inTenant(TEST_TENANT_ID, () => refreshContentLists([fresh, shop.a55]));
        assert.equal(written, 1);
        const list = await storedList(fresh, "similar");
        assert.include(list!.ids, shop.a55);
        assert.isTrue(list!.sources.every((source) => source === NEIGHBOR_SOURCE.content));
        assert.deepEqual(await storedList(shop.a55, "similar"), before);
    });

    test("the harness splits by time, never targets rec-click views, and reports every strategy", async ({ assert }) => {
        const split = new Date(Date.now() - 10 * DAY);
        const shop = await phoneShop(TEST_TENANT_ID, new Date(split.getTime() - 5 * DAY));
        for (let v = 0; v < 6; v += 1)
            await seedVisit(`train-${v}`, [shop.a55, shop.a35, shop.charger], { at: new Date(split.getTime() - 3 * DAY) });
        for (let v = 0; v < 5; v += 1)
            await seedVisit(`test-${v}`, [shop.a55, shop.a35], { at: new Date(split.getTime() + 2 * DAY) });
        await seedVisit("test-rec", [shop.a55, shop.a15], { at: new Date(split.getTime() + 2 * DAY), viaRec: [shop.a15] });
        await seedVisit("train-0", [shop.a15, shop.a35], { at: new Date(split.getTime() + 3 * DAY) });

        const report = await inTenant(TEST_TENANT_ID, async () => evaluate(await loadEvalData(split, 7), { horizonDays: 7 }));
        const nextView = report.tasks.find((task) => task.task === "next_view")!;
        const coView = nextView.results.find((result) => result.strategy === "co_view")!;
        assert.equal(coView.events, 6, "five test visits plus train-0's later visit; the rec-click view is no target");
        assert.isTrue(coView.belowMinimum);
        assert.isAbove(coView.hr.value, 0.5, "a35 follows a55 in every training visit");
        assert.isAtMost(coView.hr.low, coView.hr.value);
        assert.equal(report.train.visits, 66);
        assert.lengthOf(report.tasks, 3);
        const future = report.tasks.find((task) => task.task === "next_7_days")!;
        assert.equal(future.results[0]!.events, 1, "only train-0 has a history before T and new views after it");
    });
});
