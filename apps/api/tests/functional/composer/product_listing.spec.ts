import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import type { DesignDocument, SectionInstance } from "@raayti/composer";
import { DateTime } from "luxon";

import {
    createOwner,
    dropOtherTenant,
    ensureOtherTenant,
    OTHER_TENANT_ID,
    readyToWrite,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * The product page and listing compositions through the editor API: what a draft may hold (blocks
 * per zone, counts, page settings, plain text, links, the shop's own public collections) and what
 * shoppers get once it is published.
 */

function issueCodes(body: unknown): string[] {
    const errors = (body as { errors?: Array<{ issues?: Array<{ code: string }> }> }).errors ?? [];
    return errors.flatMap((error) => (error.issues ?? []).map((issue) => issue.code));
}

const details = (doc: DesignDocument) => doc.pages.product!.zones.details!;
const rails = (doc: DesignDocument) => doc.pages.product!.zones.rails!;
const landing = (doc: DesignDocument) => doc.pages.listing!.zones.landing!;
const aboveGrid = (doc: DesignDocument) => doc.pages.listing!.zones.above_grid!;
const block = (id: string, name: string, settings: Record<string, unknown> = {}): SectionInstance => ({
    id,
    type: `bazaar.${name}`,
    v: 1,
    settings,
});

/** A collection row written past RLS (any tenant), returning its id. */
async function createCollection(tenantId: number, slug: string, isPublic = true): Promise<number> {
    const now = DateTime.utc().toSQL()!;
    const [row] = (await db
        .connection("postgres_admin")
        .table("collections")
        .insert({ tenant_id: tenantId, slug, type: "manual", is_public: isPublic, created_at: now, updated_at: now })
        .returning("id")) as Array<{ id: number }>;
    await db
        .connection("postgres_admin")
        .table("collection_translations")
        .insert({ tenant_id: tenantId, collection_id: row!.id, locale: "fa", title: `مجموعه ${slug}` })
        .catch(() => undefined);
    return Number(row!.id);
}

async function editorFor(client: Parameters<typeof startSession>[0]) {
    const owner = await createOwner({ name: "Mina" });
    return tab(client, await startSession(client, owner));
}

test.group("Composer product + listing compositions", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
        await dropOtherTenant();
    });

    test("the default draft holds today's product and listing layouts", async ({ client, assert }) => {
        const editor = await editorFor(client);
        const { document } = await readyToWrite(editor);
        assert.deepEqual(
            details(document).map((s) => s.id),
            ["p_description", "p_specs", "p_reviews"],
        );
        assert.deepEqual(
            rails(document).map((s) => s.id),
            ["p_related", "p_goes_with", "p_more_brand", "p_recent"],
        );
        assert.lengthOf(landing(document), 7);
        assert.deepEqual(aboveGrid(document), []);
        assert.deepEqual(document.pages.listing!.settings, { default_sort: "default", card_style: "standard" });
        const ranked = landing(document).find((s) => s.id === "l_ranked")!;
        assert.equal(ranked.settings.divider_before, "band");
        assert.equal(ranked.settings.divider_after, "band");
    });

    test("saves new blocks, a reorder, a phone-only hide and page settings, then publishes them", async ({ client, assert }) => {
        const editor = await editorFor(client);
        const collection = await createCollection(TEST_TENANT_ID, "picks");
        const { document } = await readyToWrite(editor);
        details(document).splice(
            1,
            0,
            block("c_badges1", "pdp_badges", { items: [{ icon: "Truck", title: { fa: "ارسال سریع" } }] }),
        );
        details(document).push(block("c_note1", "pdp_note", { body: { fa: "شارژر اصلی را به کار ببرید.\nزیر ۲۰ درصد نبرید." } }));
        rails(document).unshift(block("c_coll1", "pdp_collection", { collection: { id: collection }, count: 8 }));
        rails(document)[1]!.hidden = { mobile: true };
        document.pages.product!.settings.key_features = false;
        aboveGrid(document).push(
            block("c_intro1", "cat_banner"),
            block("c_text1", "cat_text", { title: { fa: "راهنما" }, link: "/products" }),
        );
        landing(document).splice(1, 0, block("c_coll2", "cat_collection", { collection: { id: collection } }));
        document.pages.listing!.settings = { default_sort: "newest", card_style: "list" };

        const saved = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
        saved.assertStatus(200);
        saved.assertAgainstApiSpec();
        const data = (saved.body() as { data: { document: DesignDocument; revision: number } }).data;
        assert.deepEqual(
            details(data.document).map((s) => s.id),
            ["p_description", "c_badges1", "p_specs", "p_reviews", "c_note1"],
        );
        assert.deepEqual(rails(data.document)[1]!.hidden, { mobile: true });

        /** Shoppers see nothing of it until publish. */
        const before = await client.get("/api/v1/storefront/design?template=bazaar");
        assert.isNull((before.body() as { data: unknown }).data);

        (await editor.post("/api/v1/composer/publish", { base_revision: data.revision })).assertStatus(201);
        const after = await client.get("/api/v1/storefront/design?template=bazaar");
        after.assertStatus(200);
        after.assertAgainstApiSpec();
        const published = (
            after.body() as {
                data: { document: DesignDocument; refs: { collections: Record<string, { slug: string }> } };
            }
        ).data;
        assert.equal(published.document.pages.listing!.settings.default_sort, "newest");
        assert.equal(published.document.pages.product!.settings.key_features, false);
        assert.deepEqual(
            aboveGrid(published.document).map((s) => s.type),
            ["bazaar.cat_banner", "bazaar.cat_text"],
        );
        assert.equal(published.refs.collections[String(collection)]?.slug, "picks");
    });

    const invalid: Array<[string, (doc: DesignDocument, ids: { foreign: number; hidden: number }) => void, string]> = [
        [
            "a category hero on the landing",
            (doc) => landing(doc).push(block("x_hero1", "cat_banner")),
            "section_not_allowed_in_zone",
        ],
        ["a note in the rails", (doc) => rails(doc).push(block("x_note1", "pdp_note")), "section_not_allowed_in_zone"],
        [
            "a product block on the listing",
            (doc) => landing(doc).push(block("x_trust1", "pdp_trust")),
            "section_not_allowed_on_page",
        ],
        ["the buy box", (doc) => (doc.pages.product!.zones.buy_box = []), "locked_zone"],
        ["the listing grid", (doc) => (doc.pages.listing!.zones.grid = []), "locked_zone"],
        ["dropping the reviews", (doc) => details(doc).splice(2, 1), "required_section_missing"],
        ["dropping see-all", (doc) => landing(doc).pop(), "required_section_missing"],
        [
            "trust twice",
            (doc) => {
                details(doc).push(block("x_trust1", "pdp_trust"));
                rails(doc).push(block("x_trust2", "pdp_trust"));
            },
            "max_per_page",
        ],
        [
            "a fifth block above the grid",
            (doc) => {
                aboveGrid(doc).push(block("x_hero1", "cat_banner"), block("x_banners1", "cat_banners"));
                for (let i = 0; i < 3; i += 1) aboveGrid(doc).push(block(`x_text${i}`, "cat_text"));
            },
            "zone_max",
        ],
        ["an unknown default sort", (doc) => (doc.pages.listing!.settings.default_sort = "random"), "setting_invalid"],
        [
            "HTML in a note",
            (doc) => details(doc).push(block("x_note1", "pdp_note", { body: { fa: "<img src=x onerror=alert(1)>" } })),
            "text_html",
        ],
        [
            "a javascript: link",
            (doc) => aboveGrid(doc).push(block("x_text1", "cat_text", { link: "javascript:alert(1)" })),
            "link_invalid",
        ],
        [
            "a badge icon off the list",
            (doc) => details(doc).push(block("x_badges1", "pdp_badges", { items: [{ icon: "Skull", title: { fa: "x" } }] })),
            "setting_invalid",
        ],
        [
            "another shop's collection",
            (doc, ids) => rails(doc).push(block("x_coll1", "pdp_collection", { collection: { id: ids.foreign } })),
            "collection_not_found",
        ],
        [
            "a private collection",
            (doc, ids) => aboveGrid(doc).push(block("x_coll2", "cat_collection", { collection: { id: ids.hidden } })),
            "collection_not_found",
        ],
    ];
    for (const [name, mutate, expected] of invalid) {
        test(`refuses ${name} (422 ${expected})`, async ({ client, assert }) => {
            const editor = await editorFor(client);
            const foreign = await createCollection(OTHER_TENANT_ID, "theirs");
            const hidden = await createCollection(TEST_TENANT_ID, "hidden", false);
            const { document } = await readyToWrite(editor);
            mutate(document, { foreign, hidden });
            const res = await editor.put("/api/v1/composer/design", { base_revision: 0, document });
            res.assertStatus(422);
            assert.include(issueCodes(res.body()), expected);
        });
    }
});
