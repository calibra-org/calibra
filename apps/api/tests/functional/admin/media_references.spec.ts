import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Customer from "#models/customer";
import Media from "#models/media";
import User from "#models/user";
import { makeUser } from "#tests/helpers/members";
import { OTHER_TENANT_ID, dropOtherTenant, ensureOtherTenant } from "#tests/helpers/other_tenant";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * `GET /api/v1/admin/media/{id}/references` («کاربردها») and the usage it feeds into the library
 * list (`usage_count`, `type=unattached`) and the delete. Rows are written past RLS on the admin
 * connection so each reference kind can be staged without its own admin flow.
 */

interface ReferenceBody {
    kind: string;
    role: string;
    id: number | null;
    label: string | null;
    detail: string | null;
    trashed: boolean;
}

const now = () => DateTime.utc().toSQL()!;
const admin = () => db.connection("postgres_admin");

async function createAdmin(): Promise<User> {
    const user = await makeUser({ email: "admin@media-refs.test", passwordHash: "Passw0rd1!", role: "owner", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return user;
}

async function image(name: string): Promise<Media> {
    return Media.create({
        kind: "image",
        url: `https://media.test/tenants/${TEST_TENANT_ID}/media/${name}.webp`,
        mime: "image/webp",
        filename: `${name}.jpg`,
        width: 1200,
        height: 800,
        sizeBytes: 1000,
        attributes: {
            variants: {
                large: { url: `https://media.test/tenants/${TEST_TENANT_ID}/media/${name}-large.webp`, width: 1024, height: 683 },
            },
        },
    });
}

async function insert(table: string, row: Record<string, unknown>, tenantId = TEST_TENANT_ID): Promise<number> {
    const [created] = (await admin()
        .table(table)
        .insert({ tenant_id: tenantId, ...row })
        .returning("id")) as Array<{ id: number | string }>;
    return Number(created!.id);
}

/** A row in a table without an `id` column (the translation tables). */
async function insertRow(table: string, row: Record<string, unknown>): Promise<void> {
    await admin()
        .table(table)
        .insert({ tenant_id: TEST_TENANT_ID, created_at: now(), updated_at: now(), ...row });
}

/** A product with fa + en names («محصول {id}» / «Product {id}»). */
async function product(sku: string): Promise<number> {
    const id = await insert("products", {
        type: "simple",
        sku,
        status: "publish",
        attributes: "{}",
        created_at: now(),
        updated_at: now(),
    });
    for (const [locale, name] of [
        ["fa", `محصول ${id}`],
        ["en", `Product ${id}`],
    ] as const) {
        await insertRow("product_translations", { product_id: id, locale, name, slug: `${locale}-${sku.toLowerCase()}` });
    }
    return id;
}

async function references(client: ApiClient, user: User, mediaId: number) {
    return client.get(`/api/v1/admin/media/${mediaId}/references`).header("Accept-Language", "fa").loginAs(user);
}

test.group("/api/v1/admin/media/{id}/references", (group) => {
    group.each.setup(async () => {
        await db.rawQuery(`TRUNCATE TABLE "media" RESTART IDENTITY CASCADE`);
        await db.rawQuery(`TRUNCATE TABLE "users" RESTART IDENTITY CASCADE`);
        await admin()
            .from("products")
            .where("tenant_id", TEST_TENANT_ID)
            .whereIn("sku", ["SKU-PHONE", "SKU-CASE", "SKU-GALLERY"])
            .delete();
        await admin().from("storefront_designs").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("storefront_design_versions").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("settings").where("tenant_id", TEST_TENANT_ID).where("group_key", "branding").delete();
        return async () => {
            await admin().from("storefront_designs").where("tenant_id", TEST_TENANT_ID).delete();
            await admin().from("storefront_design_versions").where("tenant_id", TEST_TENANT_ID).delete();
            await admin().from("settings").where("tenant_id", TEST_TENANT_ID).where("group_key", "branding").delete();
            await dropOtherTenant();
        };
    });

    test("unauthenticated GET returns 401", async ({ client }) => {
        const file = await image("anon");
        (await client.get(`/api/v1/admin/media/${file.id}/references`)).assertStatus(401);
    });

    test("an unused file has no references and counts as unused in the list", async ({ client, assert }) => {
        const user = await createAdmin();
        const file = await image("lonely");

        const response = await references(client, user, Number(file.id));
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(response.body(), { data: [], meta: { total: 0 } });

        const list = await client.get("/api/v1/admin/media").loginAs(user);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.equal(list.body().data[0].usage_count, 0);
        const unused = await client.get("/api/v1/admin/media").qs({ type: "unattached" }).loginAs(user);
        assert.deepEqual(
            unused.body().data.map((row: { id: number }) => row.id),
            [Number(file.id)],
        );
    });

    test("product featured / gallery / variation / download / description images", async ({ client, assert }) => {
        const user = await createAdmin();
        const cover = await image("cover");
        const shared = await image("shared");
        const phone = await product("SKU-PHONE");
        const other = await product("SKU-CASE");
        await insert("product_images", {
            product_id: phone,
            media_id: cover.id,
            position: 0,
            created_at: now(),
            updated_at: now(),
        });
        await insert("product_images", {
            product_id: phone,
            media_id: shared.id,
            position: 1,
            created_at: now(),
            updated_at: now(),
        });
        await insert("product_variations", {
            product_id: other,
            sku: "SKU-CASE-RED",
            image_media_id: shared.id,
            attributes: "{}",
        });
        await insert("product_downloads", {
            product_id: other,
            media_id: shared.id,
            position: 0,
            file_label: "راهنما",
            created_at: now(),
            updated_at: now(),
        });
        await admin()
            .from("product_translations")
            .where("product_id", String(other))
            .where("locale", "fa")
            .update({ description: `<p>متن</p><img src="${shared.url.replace(".webp", "-large.webp")}" alt="x">` });

        const featured = await references(client, user, Number(cover.id));
        featured.assertStatus(200);
        featured.assertAgainstApiSpec();
        assert.deepEqual(featured.body().data, [
            { kind: "product", role: "featured", id: phone, label: `محصول ${phone}`, detail: "SKU-PHONE", trashed: false },
        ]);

        const response = await references(client, user, Number(shared.id));
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = response.body().data as ReferenceBody[];
        assert.sameDeepMembers(
            rows.map((row) => [row.role, row.id, row.detail]),
            [
                ["gallery", phone, "SKU-PHONE"],
                ["variation", other, "SKU-CASE-RED"],
                ["download", other, "راهنما"],
                ["description", other, "SKU-CASE"],
            ],
        );
        assert.equal(response.body().meta.total, 4);

        const list = await client.get("/api/v1/admin/media").loginAs(user);
        const counts = Object.fromEntries(
            list.body().data.map((row: { id: number; usage_count: number }) => [row.id, row.usage_count]),
        );
        assert.deepEqual(counts, { [Number(cover.id)]: 1, [Number(shared.id)]: 4 });
    });

    test("taxonomy, collection, page, banner, design and branding references, named in the request locale", async ({
        client,
        assert,
    }) => {
        const user = await createAdmin();
        const file = await image("everywhere");
        const brand = await insert("product_brands", {
            image_media_id: file.id,
            menu_order: 0,
            attributes: "{}",
            created_at: now(),
            updated_at: now(),
        });
        await insertRow("product_brand_translations", { brand_id: brand, locale: "fa", name: "سامسونگ", slug: "samsung-fa" });
        await insertRow("product_brand_translations", { brand_id: brand, locale: "en", name: "Samsung", slug: "samsung" });
        const category = await insert("product_categories", {
            image_media_id: file.id,
            display: "default",
            menu_order: 0,
            attributes: "{}",
            created_at: now(),
            updated_at: now(),
        });
        await insertRow("product_category_translations", { category_id: category, locale: "fa", name: "گوشی", slug: "phones" });
        const collection = await insert("collections", {
            slug: "summer",
            type: "manual",
            image_media_id: file.id,
            created_at: now(),
            updated_at: now(),
        });
        await insert("collection_translations", { collection_id: collection, locale: "fa", title: "تابستانه" });
        const docWith = {
            schema: 2,
            page: { zones: { main: [{ id: "s1", type: "x", settings: { image: { media_id: Number(file.id) } } }] } },
        };
        const page = await insert("shop_pages", {
            slug: "about",
            template_key: "bazaar",
            og_image_id: file.id,
            draft: JSON.stringify(docWith),
            draft_hash: "1".repeat(64),
            created_at: now(),
            updated_at: now(),
        });
        await insert("shop_page_translations", {
            page_id: page,
            locale: "fa",
            title: "دربارهٔ ما",
            created_at: now(),
            updated_at: now(),
        });
        const design = await insert("storefront_designs", {
            template_key: "bazaar",
            draft: JSON.stringify({ schema: 2, theme: { identity: { logo: { media_id: Number(file.id) } } }, pages: {} }),
            draft_revision: 1,
            draft_hash: "2".repeat(64),
            draft_updated_at: now(),
            created_at: now(),
            updated_at: now(),
        });
        /** The published design shows the file as a hero slide (desktop and mobile artwork): a banner. */
        const slide = { id: "sl_one111", image: { media_id: Number(file.id) }, mobile_image: { media_id: Number(file.id) } };
        const version = await insert("storefront_design_versions", {
            template_key: "bazaar",
            number: 1,
            document: JSON.stringify({
                schema: 2,
                pages: { home: { zones: { main: [{ id: "d_hero", type: "bazaar.hero", settings: { slides: [slide] } }] } } },
            }),
            document_hash: "3".repeat(64),
            source: "publish",
            created_at: now(),
        });
        await admin().from("storefront_designs").where("id", design).update({ published_version_id: version });
        await insertRow("settings", {
            group_key: "branding",
            key: "logo_media_id",
            value: JSON.stringify(Number(file.id)),
            type: "json",
        });

        const response = await references(client, user, Number(file.id));
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(
            (response.body().data as ReferenceBody[]).map((row) => [row.kind, row.role, row.id, row.label]),
            [
                ["category", "image", category, "گوشی"],
                ["brand", "image", brand, "سامسونگ"],
                ["collection", "image", collection, "تابستانه"],
                ["page", "content_draft", page, "دربارهٔ ما"],
                ["page", "og_image", page, "دربارهٔ ما"],
                ["banner", "design_published", null, null],
                ["design", "design_draft", null, null],
                ["branding", "logo", null, null],
            ],
        );

        const english = await client
            .get(`/api/v1/admin/media/${file.id}/references`)
            .header("Accept-Language", "en")
            .loginAs(user);
        assert.include(
            (english.body().data as ReferenceBody[]).map((row) => row.label),
            "Samsung",
        );

        const overview = await client.get("/api/v1/admin/media/overview").loginAs(user);
        overview.assertAgainstApiSpec();
        const groups = overview.body().data.groups;
        assert.equal(groups.categories, 1);
        assert.equal(groups.brands, 1);
        assert.equal(groups.collections, 1);
        assert.equal(groups.banners, 1);
        for (const group of ["categories", "brands", "collections", "banners", "design"]) {
            const listed = await client.get("/api/v1/admin/media").qs({ group }).loginAs(user);
            listed.assertStatus(200);
            assert.include(
                listed.body().data.map((row: { id: number }) => row.id),
                Number(file.id),
                group,
            );
        }
    });

    test("another shop's rows never show up, and another shop's file is a 404", async ({ client, assert }) => {
        const user = await createAdmin();
        const file = await image("mine");
        await ensureOtherTenant();
        const slide = { id: "sl_other1", image: { media_id: Number(file.id) }, alt: { fa: "بنر" } };
        await insert(
            "storefront_designs",
            {
                template_key: "bazaar",
                draft: JSON.stringify({
                    schema: 2,
                    pages: { home: { zones: { main: [{ id: "d_hero", type: "bazaar.hero", settings: { slides: [slide] } }] } } },
                }),
                draft_revision: 1,
                draft_hash: "4".repeat(64),
                draft_updated_at: now(),
                created_at: now(),
                updated_at: now(),
            },
            OTHER_TENANT_ID,
        );
        const foreign = await insert(
            "media",
            {
                kind: "image",
                url: "https://media.test/tenants/100091/media/other.webp",
                mime: "image/webp",
                filename: "other.webp",
                attributes: "{}",
                created_at: now(),
                updated_at: now(),
            },
            OTHER_TENANT_ID,
        );

        const response = await references(client, user, Number(file.id));
        response.assertStatus(200);
        assert.deepEqual(response.body().data, []);
        (await references(client, user, foreign)).assertStatus(404);
    });

    test("deleting a file used in a gallery detaches it instead of failing", async ({ client, assert }) => {
        const user = await createAdmin();
        const file = await image("gallery");
        const owner = await product("SKU-GALLERY");
        await insert("product_images", {
            product_id: owner,
            media_id: file.id,
            position: 0,
            created_at: now(),
            updated_at: now(),
        });

        (await client.delete(`/api/v1/admin/media/${file.id}`).loginAs(user)).assertStatus(204);
        const left = await admin().from("product_images").where("product_id", String(owner)).count("* as total");
        assert.equal(Number(left[0].total), 0);
    });
});
