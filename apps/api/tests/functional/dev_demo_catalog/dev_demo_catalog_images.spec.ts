import ace from "@adonisjs/core/services/ace";
import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import DevDemoCatalogImages from "#commands/dev_demo_catalog_images";
import { productUrl, searchUrl } from "#services/dev_demo_catalog/digikala";
import { keyFromPublicUrl } from "#services/media_storage";
import { fixtureFetch, normalizedImage, productResponse, searchResponse, tinyJpeg } from "#tests/helpers/digikala_fixtures";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * `dev:demo-catalog-images` end to end on the test tenant, with a fixture fetch (no network):
 * production refusal, dry run, attach through the real media pipeline (Drive fake), idempotent
 * re-run, and `--realistic` names / brand / prices.
 */
const PLACEHOLDER_URL = "http://media.test/calibra-media-test/tenants/100000/media/placeholder.webp";

async function seedDemoProduct(): Promise<{ productId: number; placeholderId: number }> {
    const now = new Date();
    const [category] = await db.table("product_categories").returning("id").insert({ created_at: now, updated_at: now });
    await db.table("product_category_translations").insert({
        category_id: category.id,
        locale: "en",
        name: "Headphones",
        slug: "bk-headphones",
        created_at: now,
        updated_at: now,
    });
    const [product] = await db.table("products").returning("id").insert({
        sku: "BULK-000001-TEST",
        type: "simple",
        status: "publish",
        regular_price: 25_000_000,
        created_at: now,
        updated_at: now,
    });
    await db.table("product_translations").insert([
        {
            product_id: product.id,
            locale: "en",
            name: "Bose WH-1000XM5 Headphones",
            slug: "bose-wh-1000xm5-headphones",
            created_at: now,
            updated_at: now,
        },
        {
            product_id: product.id,
            locale: "fa",
            name: "هدفون Bose مدل WH-1000XM5",
            slug: "هدفون-bose",
            created_at: now,
            updated_at: now,
        },
    ]);
    await db
        .table("product_category_links")
        .insert({ product_id: product.id, category_id: category.id, created_at: now, updated_at: now });
    const [placeholder] = await db.table("media").returning("id").insert({
        kind: "image",
        url: PLACEHOLDER_URL,
        mime: "image/webp",
        alt: "Calibra mock 1",
        attributes: {},
        created_at: now,
        updated_at: now,
    });
    await db
        .table("product_images")
        .insert({ product_id: product.id, media_id: placeholder.id, position: 0, created_at: now, updated_at: now });
    return { productId: Number(product.id), placeholderId: Number(placeholder.id) };
}

async function routes(): Promise<Map<string, unknown>> {
    const jpeg = await tinyJpeg();
    return new Map<string, unknown>([
        [
            searchUrl("هدفون بوز"),
            searchResponse([
                { id: 501, title: "اسپیکر بوز مدل SoundLink", brand: "بوز", image: "spk" },
                {
                    id: 502,
                    title: "هدفون بلوتوثی بوز مدل WH-1000XM5 Edition",
                    brand: "بوز",
                    image: "main502",
                    selling: 180_000_000,
                    rrp: 220_000_000,
                },
            ]),
        ],
        [
            productUrl(502),
            productResponse({
                id: 502,
                title: "هدفون بلوتوثی بوز مدل WH-1000XM5 Edition",
                brand: "بوز",
                brandCode: "bose",
                brandEn: "bose",
                image: "main502",
                gallery: ["g1", "g2"],
                selling: 180_000_000,
                rrp: 220_000_000,
            }),
        ],
        [normalizedImage("main502"), jpeg],
        [normalizedImage("g1"), jpeg],
        [normalizedImage("g2"), jpeg],
    ]);
}

async function run(args: string[]) {
    const command = await ace.create(DevDemoCatalogImages, [`--tenant=${TEST_TENANT_ID}`, "--delay=0", ...args]);
    await command.exec();
    return command;
}

async function productImages(productId: number) {
    return db
        .from("product_images as i")
        .join("media as m", "m.id", "i.media_id")
        .where("i.product_id", productId)
        .orderBy("i.position")
        .select("i.position", "m.id", "m.url", "m.mime", "m.attributes");
}

test.group("dev:demo-catalog-images", (group) => {
    let cacheDir: string;

    group.setup(() => {
        ace.ui.switchMode("raw");
        return () => ace.ui.switchMode("normal");
    });

    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        cacheDir = await fs.mkdtemp(join(tmpdir(), "calibra-demo-cache-"));
        return async () => {
            DevDemoCatalogImages.fetchImpl = null;
            await fs.rm(cacheDir, { recursive: true, force: true });
            await cleanup();
        };
    });

    test("refuses to run with NODE_ENV=production", async ({ assert }) => {
        const fetchImpl = fixtureFetch(new Map());
        DevDemoCatalogImages.fetchImpl = fetchImpl;
        const previous = process.env.NODE_ENV;
        process.env.NODE_ENV = "production";
        try {
            const command = await run([`--cache-dir=${cacheDir}`]);
            assert.equal(command.exitCode, 1);
        } finally {
            process.env.NODE_ENV = previous;
        }
        assert.deepEqual(fetchImpl.calls, []);
    });

    test("refuses a cache dir inside the repository", async ({ assert }) => {
        const command = await run(["--cache-dir=tmp/demo-cache"]);
        assert.equal(command.exitCode, 1);
    });

    test("--dry-run plans the match but writes nothing", async ({ assert }) => {
        const { productId, placeholderId } = await seedDemoProduct();
        DevDemoCatalogImages.fetchImpl = fixtureFetch(await routes());

        const command = await run([`--cache-dir=${cacheDir}`, "--dry-run", "--realistic"]);
        command.assertSucceeded();
        assert.isTrue(command.ui.logger.getLogs().some((log) => log.message.includes("dkp-502")));

        const images = await productImages(productId);
        assert.deepEqual(
            images.map((i) => Number(i.id)),
            [placeholderId],
        );
        assert.equal((await db.from("media").count("* as n").first()).n, "1");
        const name = await db.from("product_translations").where({ product_id: productId, locale: "en" }).first();
        assert.equal(name.name, "Bose WH-1000XM5 Headphones");
    });

    test("attaches main + gallery through the media pipeline and is idempotent", async ({ assert }) => {
        const { productId, placeholderId } = await seedDemoProduct();
        const fetchImpl = fixtureFetch(await routes());
        DevDemoCatalogImages.fetchImpl = fetchImpl;

        (await run([`--cache-dir=${cacheDir}`])).assertSucceeded();

        const images = await productImages(productId);
        assert.lengthOf(images, 3);
        assert.deepEqual(
            images.map((i) => i.attributes.dev_demo.image_url),
            [normalizedImage("main502"), normalizedImage("g1"), normalizedImage("g2")],
        );
        for (const image of images) {
            assert.equal(image.mime, "image/webp");
            assert.equal(image.attributes.dev_demo.product_id, 502);
            const key = keyFromPublicUrl(image.url)!;
            assert.isTrue(key.startsWith(`tenants/${TEST_TENANT_ID}/media/`));
            assert.isTrue(await drive.use("media").exists(key));
            assert.properties(image.attributes.variants, ["thumbnail", "medium", "large"]);
        }
        /** The placeholder link is gone but the shared placeholder media row is untouched. */
        assert.notInclude(
            images.map((i) => Number(i.id)),
            placeholderId,
        );
        assert.exists(await db.from("media").where("id", placeholderId).first());

        /** Re-run: already done → no network, no new media. */
        const callsBefore = fetchImpl.calls.length;
        const mediaBefore = (await db.from("media").count("* as n").first()).n;
        (await run([`--cache-dir=${cacheDir}`])).assertSucceeded();
        assert.equal(fetchImpl.calls.length, callsBefore);
        assert.equal((await db.from("media").count("* as n").first()).n, mediaBefore);

        /** --refresh redoes it, reusing the same demo media rows instead of duplicating them. */
        (await run([`--cache-dir=${cacheDir}`, "--refresh"])).assertSucceeded();
        assert.equal((await db.from("media").count("* as n").first()).n, mediaBefore);
        assert.lengthOf(await productImages(productId), 3);
    });

    test("--realistic overwrites names, brand and Rial prices — idempotently", async ({ assert }) => {
        const { productId } = await seedDemoProduct();
        DevDemoCatalogImages.fetchImpl = fixtureFetch(await routes());

        (await run([`--cache-dir=${cacheDir}`, "--realistic", "--gallery=0"])).assertSucceeded();
        (await run([`--cache-dir=${cacheDir}`, "--realistic", "--gallery=0"])).assertSucceeded();

        assert.lengthOf(await productImages(productId), 1);
        const product = await db.from("products").where("id", productId).first();
        assert.equal(Number(product.regular_price), 220_000_000);
        assert.equal(Number(product.sale_price), 180_000_000);

        const names = await db.from("product_translations").where("product_id", productId).orderBy("locale");
        assert.deepEqual(
            names.map((n) => [n.locale, n.name]),
            [
                ["en", "Bose WH-1000XM5 Edition Headphones"],
                ["fa", "هدفون بلوتوثی بوز مدل WH-1000XM5 Edition"],
            ],
        );
        assert.isTrue(names[0].slug.endsWith("-bulk-000001-test"));

        const brands = await db
            .from("product_brand_links as l")
            .join("product_brand_translations as t", "t.brand_id", "l.brand_id")
            .where("l.product_id", productId)
            .orderBy("t.locale")
            .select("t.locale", "t.name");
        assert.deepEqual(
            brands.map((b) => [b.locale, b.name]),
            [
                ["en", "Bose"],
                ["fa", "بوز"],
            ],
        );
        assert.equal((await db.from("product_brands").count("* as n").first()).n, "1");
    });
});
