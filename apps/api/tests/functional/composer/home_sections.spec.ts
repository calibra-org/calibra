import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { DesignDocument, SectionInstance } from "@calibra/composer";
import { SERVICE_BADGE_PRESETS } from "@calibra/composer/bazaar";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Collection from "#models/collection";
import CollectionTranslation from "#models/collection_translation";
import { createCategory } from "#tests/functional/catalog/helpers";
import {
    createOwner,
    createForeignImage,
    createImage,
    dropOtherTenant,
    ensureOtherTenant,
    homeMain,
    OTHER_TENANT_ID,
    readyToWrite,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";

/**
 * The bazaar home catalogue through the API: every gallery-only home section (collection rail,
 * category rail, category spotlight, text + image story, service badges) is accepted with the shop's
 * own picks, published, and served with its references resolved; and the server refuses what the
 * validator must refuse (another shop's or a private collection, another shop's category or image,
 * markup in titles, script links, uncurated icons, out-of-range counts, too many copies).
 */

function issueCodes(body: unknown): string[] {
    const errors = (body as { errors?: Array<{ issues?: Array<{ code: string }> }> }).errors ?? [];
    return errors.flatMap((error) => (error.issues ?? []).map((issue) => issue.code));
}

let serial = 0;
const sectionId = (prefix: string) => `${prefix}_${(serial += 1).toString().padStart(4, "0")}`;

function section(type: string, settings: Record<string, unknown>): SectionInstance {
    return { id: sectionId(type.replace("bazaar.", "").slice(0, 8)), type, v: 1, settings };
}

async function ownCollection(options: { isPublic?: boolean } = {}): Promise<Collection> {
    serial += 1;
    const collection = await Collection.create({
        slug: `home-rail-${serial}`,
        type: "manual",
        rules: {},
        imageMediaId: null,
        isPublic: options.isPublic ?? true,
        showOnHome: false,
        position: serial,
    });
    await CollectionTranslation.create({ collectionId: collection.id, locale: "fa", title: "پیشنهاد هفته", description: null });
    await CollectionTranslation.create({ collectionId: collection.id, locale: "en", title: "Weekly picks", description: null });
    return collection;
}

/** A row of the other tenant (written past RLS); returns its id. */
async function foreignRow(table: "collections" | "product_categories"): Promise<number> {
    const now = DateTime.utc().toSQL()!;
    const values =
        table === "collections"
            ? { tenant_id: OTHER_TENANT_ID, slug: `foreign-${Date.now()}`, type: "manual", is_public: true }
            : { tenant_id: OTHER_TENANT_ID, display: "default", menu_order: 0, attributes: JSON.stringify({}) };
    const [row] = (await db
        .connection("postgres_admin")
        .table(table)
        .insert({ ...values, created_at: now, updated_at: now })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

async function editor(client: Parameters<typeof startSession>[0]) {
    const owner = await createOwner({ name: "Mina" });
    return tab(client, await startSession(client, owner));
}

test.group("Composer home catalogue: gallery sections", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
        const admin = db.connection("postgres_admin");
        await admin.from("collections").where("tenant_id", OTHER_TENANT_ID).delete();
        await admin.from("product_categories").where("tenant_id", OTHER_TENANT_ID).delete();
        await dropOtherTenant();
    });

    test("accepts the new home sections with the shop's own picks and serves them resolved", async ({ client, assert }) => {
        const tabA = await editor(client);
        const collection = await ownCollection();
        const category = await createCategory({ fa: { name: "گوشی" }, en: { name: "Phones" } });
        const image = await createImage("story");
        const { document } = await readyToWrite(tabA);
        homeMain(document).push(
            section("bazaar.collection_rail", { collection: { id: Number(collection.id) }, title: { fa: "منتخب این هفته" } }),
            section("bazaar.category_rail", { category: { id: Number(category.id) }, sort: "newest", count: 8 }),
            section("bazaar.category_spotlight", { category: { id: Number(category.id) }, tone: "muted" }),
            section("bazaar.story", {
                image: { media_id: Number(image.id) },
                title: { fa: "داستان ما", en: "Our story" },
                body: { fa: "از ۱۴۰۰ کنار شما هستیم.\nبا ارسال سریع." },
                cta: { fa: "بیشتر بخوانید" },
                link: "/category/phones",
                layout: "image_end",
            }),
            section("bazaar.service_badges", { items: SERVICE_BADGE_PRESETS.shipping }),
        );
        const saved = await tabA.put("/api/v1/composer/design", { base_revision: 0, document });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        const stored = homeMain((saved.body() as { data: { document: DesignDocument } }).data.document);
        assert.lengthOf(stored, 22);
        assert.deepInclude(stored.at(-4)!.settings, { sort: "newest", count: 8, card: "boxed", title: null });
        assert.deepInclude(stored.at(-2)!.settings, {
            layout: "image_end",
            tone: "muted",
            link: { v: 1, kind: "path", href: "/category/phones" },
        });

        (await tabA.post("/api/v1/composer/publish", { base_revision: 1 })).assertStatus(201);
        const res = await client.get("/api/v1/storefront/design").header("Accept-Language", "en");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as {
            data: {
                document: DesignDocument;
                refs: {
                    collections: Record<string, { slug: string; title: string }>;
                    categories: Record<string, { name: string }>;
                    media: Record<string, { url: string }>;
                };
            };
        };
        assert.equal(body.data.refs.collections[String(collection.id)]!.slug, collection.slug);
        assert.equal(body.data.refs.collections[String(collection.id)]!.title, "Weekly picks");
        assert.equal(body.data.refs.categories[String(category.id)]!.name, "Phones");
        assert.equal(body.data.refs.media[String(image.id)]!.url, image.url);
        assert.lengthOf(homeMain(body.data.document), 22);
    });

    const refused: Array<[string, (ids: Record<string, number>) => SectionInstance, string]> = [
        [
            "another shop's collection",
            (ids) => section("bazaar.collection_rail", { collection: { id: ids.foreignCollection } }),
            "collection_not_found",
        ],
        [
            "a private collection",
            (ids) => section("bazaar.collection_rail", { collection: { id: ids.privateCollection } }),
            "collection_not_found",
        ],
        [
            "another shop's category",
            (ids) => section("bazaar.category_rail", { category: { id: ids.foreignCategory } }),
            "category_not_found",
        ],
        [
            "another shop's image in a story",
            (ids) => section("bazaar.story", { image: { media_id: ids.foreignImage }, title: { fa: "x" } }),
            "media_not_found",
        ],
        ["markup in a rail title", () => section("bazaar.category_rail", { title: { fa: "<b>حراج</b>" } }), "text_html"],
        ["a script link in a story", () => section("bazaar.story", { link: "javascript:alert(1)" }), "link_invalid"],
        [
            "an uncurated badge icon",
            () => section("bazaar.service_badges", { items: [{ icon: "Skull", title: { fa: "x" } }] }),
            "setting_invalid",
        ],
        ["a rail count out of range", () => section("bazaar.collection_rail", { count: 40 }), "setting_invalid"],
        ["a sort the rail does not offer", () => section("bazaar.category_rail", { sort: "price_asc" }), "setting_invalid"],
    ];
    for (const [name, build, expected] of refused) {
        test(`refuses ${name} (422 ${expected})`, async ({ client, assert }) => {
            const tabA = await editor(client);
            const ids = {
                foreignCollection: await foreignRow("collections"),
                foreignCategory: await foreignRow("product_categories"),
                foreignImage: await createForeignImage(),
                privateCollection: Number((await ownCollection({ isPublic: false })).id),
            };
            const { document } = await readyToWrite(tabA);
            homeMain(document).push(build(ids));
            const res = await tabA.put("/api/v1/composer/design", { base_revision: 0, document });
            res.assertStatus(422);
            assert.include(issueCodes(res.body()), expected);
        });
    }

    test("refuses more copies of a section than its cap", async ({ client, assert }) => {
        const tabA = await editor(client);
        const { document } = await readyToWrite(tabA);
        for (let i = 0; i < 4; i += 1) homeMain(document).push(section("bazaar.category_spotlight", {}));
        const res = await tabA.put("/api/v1/composer/design", { base_revision: 0, document });
        res.assertStatus(422);
        assert.include(issueCodes(res.body()), "max_per_page");
    });

    test("an empty picker is saved (the editor hints), never a shopper error", async ({ client, assert }) => {
        const tabA = await editor(client);
        const { document } = await readyToWrite(tabA);
        homeMain(document).push(section("bazaar.collection_rail", {}));
        const res = await tabA.put("/api/v1/composer/design", { base_revision: 0, document });
        res.assertStatus(200);
        assert.isNull(homeMain((res.body() as { data: { document: DesignDocument } }).data.document).at(-1)!.settings.collection);
    });
});
