import ace from "@adonisjs/core/services/ace";
import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import DevDemoShop from "#commands/dev_demo_shop";
import { productUrl } from "#services/dev_demo_catalog/digikala";
import type { DemoShopPreset } from "#services/dev_demo_shop/shops";
import { keyFromPublicUrl } from "#services/media_storage";
import { fixtureFetch } from "#tests/helpers/digikala_fixtures";
import { BASIC_ID, FIXTURE_CATEGORY, PHONE_ID, REAL_REVIEWER, shopRoutes } from "#tests/helpers/digikala_shop_fixtures";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * `dev:demo-shop` end to end on the test tenant with a fixture fetch (no network): production
 * refusal, dry run, a two-product import (taxonomy, variations with swatches, grouped specs, key
 * features, warranty, media pipeline, anonymized reviews), idempotent re-run, and resuming after a
 * failed fetch.
 */
const PRESET: DemoShopPreset = {
    slug: TEST_TENANT_SLUG,
    source: "digikala",
    department: "fixture-department",
    name: { fa: "فروشگاه آزمایشی", en: "Fixture Shop" },
    tagline: { fa: "شعار آزمایشی", en: "Fixture tagline" },
    about: { fa: "درباره", en: "About" },
    ownerEmail: "owner@test.calibra.dev",
    provision: false,
    palette: { accent: "oklch(60% 0.14 175)" },
    roots: [{ code: FIXTURE_CATEGORY, titleEn: "Phones", weight: 1 }],
};

async function run(cacheDir: string, args: string[] = []) {
    const command = await ace.create(DevDemoShop, [
        `--slug=${TEST_TENANT_SLUG}`,
        "--count=2",
        `--cache-dir=${cacheDir}`,
        "--skip-orders",
        ...args,
    ]);
    await command.exec();
    return command;
}

async function demoProducts() {
    return db.from("products").where("tenant_id", TEST_TENANT_ID).whereILike("sku", "DK-%").orderBy("sku").select("*");
}

async function count(table: string): Promise<number> {
    const row = await db.from(table).where("tenant_id", TEST_TENANT_ID).count("* as n").first();
    return Number(row?.n ?? 0);
}

test.group("dev:demo-shop", (group) => {
    let cacheDir: string;

    group.setup(() => {
        ace.ui.switchMode("raw");
        DevDemoShop.extraPresets = { [TEST_TENANT_SLUG]: PRESET };
        return () => {
            ace.ui.switchMode("normal");
            DevDemoShop.extraPresets = {};
        };
    });

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        cacheDir = await fs.mkdtemp(join(tmpdir(), "calibra-demo-shop-"));
        return async () => {
            DevDemoShop.fetchImpl = null;
            await fs.rm(cacheDir, { recursive: true, force: true });
            await cleanup();
        };
    });

    test("refuses to run with NODE_ENV=production and fetches nothing", async ({ assert }) => {
        const fetchImpl = fixtureFetch(await shopRoutes());
        DevDemoShop.fetchImpl = fetchImpl;
        const previous = process.env.NODE_ENV;
        process.env.NODE_ENV = "production";
        try {
            const command = await run(cacheDir);
            assert.equal(command.exitCode, 1);
        } finally {
            process.env.NODE_ENV = previous;
        }
        assert.deepEqual(fetchImpl.calls, []);
        assert.lengthOf(await demoProducts(), 0);
    });

    test("refuses a cache dir inside the repository", async ({ assert }) => {
        DevDemoShop.fetchImpl = fixtureFetch(await shopRoutes());
        const command = await run("tmp/demo-shop-cache");
        assert.equal(command.exitCode, 1);
    });

    test("--dry-run plans the split from the listing and writes nothing", async ({ assert }) => {
        const fetchImpl = fixtureFetch(await shopRoutes());
        DevDemoShop.fetchImpl = fetchImpl;
        const mediaBefore = await count("media");

        const command = await run(cacheDir, ["--dry-run"]);
        command.assertSucceeded();
        assert.isTrue(command.ui.logger.getLogs().some((log) => log.message.includes(FIXTURE_CATEGORY)));
        assert.isTrue(fetchImpl.calls.every((url) => url.includes("/categories/")));
        assert.lengthOf(await demoProducts(), 0);
        assert.equal(await count("media"), mediaBefore);
        assert.equal(await count("product_categories"), 0);
    });

    test("imports a tiny category: taxonomy, variations, specs, media, anonymized reviews", async ({ assert }) => {
        DevDemoShop.fetchImpl = fixtureFetch(await shopRoutes());
        (await run(cacheDir)).assertSucceeded();

        const products = await demoProducts();
        assert.deepEqual(
            products.map((p) => [p.sku, p.type]),
            [
                [`DK-${PHONE_ID}`, "variable"],
                [`DK-${BASIC_ID}`, "simple"],
            ],
        );
        const phone = products[0];
        assert.equal(Number(phone.regular_price), 100_000_000);
        assert.equal(Number(phone.sale_price), 90_000_000);
        assert.equal(phone.weight_grams, 170);
        assert.deepEqual([phone.length_mm, phone.width_mm, phone.height_mm], [150, 70, 8]);
        assert.equal(phone.attributes.dev_demo_shop.source_id, PHONE_ID);
        assert.deepEqual(phone.attributes.dev_demo_shop.videos[0].url, "https://video.digikala.com/acme/x1.mp4");

        /** Translations: fa content, en title, key features, warranty, safe description. */
        const fa = await db.from("product_translations").where({ product_id: phone.id, locale: "fa" }).first();
        const en = await db.from("product_translations").where({ product_id: phone.id, locale: "en" }).first();
        assert.equal(en.name, "Acme X1 Mobile Phone");
        assert.deepEqual(fa.key_features, ["اندازه صفحه: 6.1 اینچ"]);
        assert.equal(fa.warranty, "گارانتی ۱۸ ماهه اکمی");
        assert.include(fa.description, "<h3>طراحی</h3>");
        assert.include(fa.description, "<p>بدنه فلزی لینک</p>");
        assert.notInclude(fa.description, "script");
        assert.notInclude(fa.description, "evil.example");
        assert.notInclude(fa.description, "dkstatics-public.digikala.com");
        assert.match(fa.description, /<img src="http:\/\/media\.test\/[^"]+tenants\/100000\/media\//);

        /** Two colours (the duplicate blue offer collapsed into the cheaper one), each with swatch hex + stock row. */
        const variations = await db.from("product_variations").where("product_id", phone.id).orderBy("sku");
        assert.deepEqual(
            variations.map((v) => [v.sku, Number(v.regular_price), v.sale_price === null ? null : Number(v.sale_price)]),
            [
                [`DK-${PHONE_ID}-70001`, 100_000_000, 90_000_000],
                [`DK-${PHONE_ID}-70002`, 95_000_000, null],
            ],
        );
        const swatches = await db
            .from("product_variation_attributes as va")
            .join("product_attribute_terms as t", "t.id", "va.term_id")
            .join("product_attribute_term_translations as tr", (join) =>
                join.on("tr.term_id", "t.id").andOnVal("tr.locale", "fa"),
            )
            .whereIn(
                "va.variation_id",
                variations.map((v) => v.id),
            )
            .select("tr.name", "t.attributes");
        assert.sameDeepMembers(
            swatches.map((s) => [s.name, s.attributes.color_hex]),
            [
                ["آبی", "#0000ff"],
                ["مشکی", "#000000"],
            ],
        );
        const colorLink = await db
            .from("product_attribute_links as l")
            .join("product_attributes as a", "a.id", "l.attribute_id")
            .where({ "l.product_id": phone.id, "a.code": "color" })
            .first();
        assert.isTrue(colorLink.used_for_variation);
        assert.equal(colorLink.display_type, "color_swatch");
        assert.equal(
            await db
                .from("inventory_items")
                .where("product_id", phone.id)
                .count("* as n")
                .first()
                .then((r) => Number(r.n)),
            2,
        );

        /** Grouped specs. */
        const specs = await db.from("product_custom_attributes").where("product_id", phone.id).orderBy("position");
        assert.deepEqual(
            specs.map((s) => [s.group_name, s.name, s.values]),
            [
                ["مشخصات کلی", "وزن", ["170 گرم"]],
                ["مشخصات کلی", "ابعاد", ["150x70x8 میلی‌متر"]],
                ["حافظه", "حافظه داخلی", ["128 گیگابایت"]],
            ],
        );

        /** Storage facet → a filterable attribute whose terms are the two values the products use. */
        const facet = await db.from("product_attributes").where("code", "dk-f77").first();
        assert.isTrue(facet.has_archives);
        const facetTerms = await db
            .from("product_attribute_terms as t")
            .join("product_attribute_term_translations as tr", (join) =>
                join.on("tr.term_id", "t.id").andOnVal("tr.locale", "fa"),
            )
            .where("t.attribute_id", facet.id)
            .orderBy("tr.name")
            .select("tr.name");
        assert.deepEqual(
            facetTerms.map((t) => t.name),
            ["128 گیگابایت", "256 گیگابایت"],
        );

        /** Category tree mirrors the breadcrumb; the phone is linked at every level. */
        const tree = await db
            .from("product_categories as c")
            .join("product_category_translations as t", (join) => join.on("t.category_id", "c.id").andOnVal("t.locale", "en"))
            .where("c.tenant_id", TEST_TENANT_ID)
            .select("c.id", "c.parent_id", "t.slug");
        const root = tree.find((c) => c.slug === `dk-${FIXTURE_CATEGORY}`);
        const child = tree.find((c) => c.slug === "dk-android-phones");
        assert.equal(child.parent_id, root.id);
        assert.lengthOf(await db.from("product_category_links").where("product_id", phone.id), 2);

        /** Brand with its logo through the media pipeline; "miscellaneous" is not a brand. */
        const brands = await db.from("product_brands").where("tenant_id", TEST_TENANT_ID);
        assert.lengthOf(brands, 1);
        assert.isNotNull(brands[0].image_media_id);
        assert.lengthOf(await db.from("product_brand_links").where("product_id", products[1].id), 0);

        /** Gallery: WebP originals + variants under the tenant prefix. */
        const images = await db
            .from("product_images as i")
            .join("media as m", "m.id", "i.media_id")
            .where("i.product_id", phone.id)
            .orderBy("i.position")
            .select("m.url", "m.mime", "m.attributes");
        assert.lengthOf(images, 3);
        for (const row of images) {
            assert.equal(row.mime, "image/webp");
            const key = keyFromPublicUrl(row.url)!;
            assert.isTrue(key.startsWith(`tenants/${TEST_TENANT_ID}/media/`));
            assert.isTrue(await drive.use("media").exists(key));
        }

        /** Reviews: anonymized, PII stripped, the all-PII one dropped, pros/cons kept, approved. */
        const reviews = await db.from("product_reviews").where("product_id", phone.id).orderBy("created_at", "desc");
        assert.lengthOf(reviews, 2);
        for (const review of reviews) {
            assert.equal(review.status, "approved");
            assert.notEqual(review.reviewer_name, REAL_REVIEWER);
            assert.match(review.reviewer_email, /@demo\.calibra\.invalid$/);
            assert.notMatch(review.body, /09\d{9}|۰۹|@example\.com/);
        }
        const detailed = reviews.find((r) => r.title === "خرید خوبی بود");
        assert.deepEqual(detailed.pros, ["باتری قوی", "صفحه روشن"]);
        assert.deepEqual(detailed.cons, ["شارژر ندارد"]);
        /** The source's 12 likes are never copied: counters only ever count real vote rows. */
        const votes = await db.from("product_review_votes").where("review_id", detailed.id);
        assert.equal(detailed.likes_count, votes.filter((v) => v.value === 1).length);
        assert.equal(detailed.dislikes_count, votes.filter((v) => v.value === -1).length);
        assert.isTrue(detailed.verified);
        const stripped = reviews.find((r) => r.title === null);
        assert.equal(stripped.body, "عالیه. برای هماهنگی به زنگ بزنید یا ایمیل بدید");
        assert.equal(new Date(stripped.created_at).toISOString().slice(0, 10), "2026-11-23");

        /** Shop profile + related links. */
        const branding = await db
            .from("settings")
            .where({ tenant_id: TEST_TENANT_ID, group_key: "branding", key: "tagline" })
            .first();
        assert.equal(branding.value, "شعار آزمایشی");
        const mock = await db.from("payment_gateways").where({ tenant_id: TEST_TENANT_ID, code: "mock" }).first();
        assert.isTrue(mock.enabled);
        assert.lengthOf(await db.from("product_cross_sells").where("product_id", phone.id), 1);

        /** The raw archive + manifest live in the cache, not the database. */
        const manifest = JSON.parse(await fs.readFile(join(cacheDir, "shops", TEST_TENANT_SLUG, "manifest.json"), "utf8"));
        assert.lengthOf(manifest.products, 2);
        assert.equal(manifest.products.find((p: { id: number }) => p.id === PHONE_ID).questions, 1);
        assert.isTrue(await fs.stat(join(cacheDir, "api", "questions", String(PHONE_ID), "page-1.json")).then(() => true));
    });

    test("is idempotent: a re-run makes no requests and writes no rows", async ({ assert }) => {
        const fetchImpl = fixtureFetch(await shopRoutes());
        DevDemoShop.fetchImpl = fetchImpl;
        (await run(cacheDir)).assertSucceeded();
        const calls = fetchImpl.calls.length;
        const before = await Promise.all(
            ["products", "product_variations", "product_reviews", "media", "product_categories", "product_brands"].map(count),
        );

        (await run(cacheDir)).assertSucceeded();
        assert.equal(fetchImpl.calls.length, calls);
        const after = await Promise.all(
            ["products", "product_variations", "product_reviews", "media", "product_categories", "product_brands"].map(count),
        );
        assert.deepEqual(after, before);
    });

    test("resumes after a failed fetch: imports only what was missing, from the cache", async ({ assert }) => {
        const broken = fixtureFetch(await shopRoutes([productUrl(BASIC_ID)]));
        DevDemoShop.fetchImpl = broken;
        (await run(cacheDir)).assertSucceeded();
        assert.deepEqual(
            (await demoProducts()).map((p) => p.sku),
            [`DK-${PHONE_ID}`],
        );

        const fixed = fixtureFetch(await shopRoutes());
        DevDemoShop.fetchImpl = fixed;
        const command = await run(cacheDir);
        command.assertSucceeded();
        assert.deepEqual(
            (await demoProducts()).map((p) => p.sku),
            [`DK-${PHONE_ID}`, `DK-${BASIC_ID}`],
        );
        /** Everything about the phone came from the cache; only the missing product was fetched. */
        assert.notInclude(fixed.calls, productUrl(PHONE_ID));
        assert.include(fixed.calls, productUrl(BASIC_ID));
        assert.isTrue(
            command.ui.logger.getLogs().some((log) => log.message.includes("1 products imported (1 already there, 0 failed)")),
        );
    });
});
