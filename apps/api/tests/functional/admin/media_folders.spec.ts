import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import Customer from "#models/customer";
import Media from "#models/media";
import type User from "#models/user";
import { makeUser } from "#tests/helpers/members";
import { OTHER_TENANT_ID, dropOtherTenant, ensureOtherTenant } from "#tests/helpers/other_tenant";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Media library folders (`/api/v1/admin/media/folders`, `/move`, `/overview`) and the list's
 * folder / smart-group / date filters.
 */

const admin = () => db.connection("postgres_admin");
const now = () => DateTime.utc().toSQL()!;

async function createAdmin(): Promise<User> {
    const user = await makeUser({
        email: "admin@media-folders.test",
        passwordHash: "Passw0rd1!",
        role: "owner",
        locale: "fa",
    });
    await Customer.create({ userId: user.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return user;
}

async function file(name: string, mime = "image/webp", createdAt?: DateTime): Promise<Media> {
    const row = await Media.create({
        kind: mime.startsWith("image/") ? "image" : "file",
        url: `https://media.test/tenants/${TEST_TENANT_ID}/media/${name}`,
        mime,
        filename: name,
        sizeBytes: 100,
        attributes: {},
    });
    if (createdAt !== undefined)
        await admin().from("media").where("id", String(row.id)).update({ created_at: createdAt.toSQL() });
    return row;
}

const as = (client: ApiClient, user: User) => ({
    get: (url: string, qs: Record<string, unknown> = {}) => client.get(url).qs(qs).loginAs(user),
    post: (url: string, body: object) => client.post(url).json(body).loginAs(user),
    patch: (url: string, body: object) => client.patch(url).json(body).loginAs(user),
    delete: (url: string) => client.delete(url).loginAs(user),
});

test.group("/api/v1/admin/media folders", (group) => {
    group.each.setup(async () => {
        await db.rawQuery(`TRUNCATE TABLE "media" RESTART IDENTITY CASCADE`);
        await db.rawQuery(`TRUNCATE TABLE "media_folders" RESTART IDENTITY CASCADE`);
        await db.rawQuery(`TRUNCATE TABLE "users" RESTART IDENTITY CASCADE`);
        await admin().from("storefront_designs").where("tenant_id", TEST_TENANT_ID).delete();
        return async () => {
            await admin().from("storefront_designs").where("tenant_id", TEST_TENANT_ID).delete();
            await dropOtherTenant();
        };
    });

    test("unauthenticated requests are 401", async ({ client }) => {
        (await client.get("/api/v1/admin/media/overview")).assertStatus(401);
        (await client.post("/api/v1/admin/media/folders").json({ name: "x" })).assertStatus(401);
        (await client.post("/api/v1/admin/media/move").json({ ids: [1], folder_id: null })).assertStatus(401);
    });

    test("create, nest two levels at most, refuse a same-name sibling, rename and reorder", async ({ client, assert }) => {
        const api = as(client, await createAdmin());
        const banners = await api.post("/api/v1/admin/media/folders", { name: "بنرها" });
        banners.assertStatus(201);
        banners.assertAgainstApiSpec();
        const bannersId = banners.body().data.id as number;
        const products = (await api.post("/api/v1/admin/media/folders", { name: "محصولات" })).body().data;
        assert.equal(products.position, 1);

        const child = await api.post("/api/v1/admin/media/folders", { name: "نوروز", parent_id: bannersId });
        child.assertStatus(201);
        assert.equal(child.body().data.parent_id, bannersId);

        const tooDeep = await api.post("/api/v1/admin/media/folders", { name: "عمیق", parent_id: child.body().data.id });
        tooDeep.assertStatus(422);
        assert.equal(tooDeep.body().errors[0].rule, "media.folder_too_deep");

        const taken = await api.post("/api/v1/admin/media/folders", { name: " بنرها " });
        taken.assertStatus(422);
        assert.equal(taken.body().errors[0].rule, "media.folder_name_taken");

        const renamed = await api.patch(`/api/v1/admin/media/folders/${products.id}`, { name: "عکس محصولات" });
        renamed.assertStatus(200);
        renamed.assertAgainstApiSpec();
        assert.equal(renamed.body().data.name, "عکس محصولات");

        /** A folder with subfolders cannot become a subfolder itself. */
        const nestParent = await api.patch(`/api/v1/admin/media/folders/${bannersId}`, { parent_id: products.id });
        nestParent.assertStatus(422);

        const reordered = await api.post("/api/v1/admin/media/folders/reorder", {
            parent_id: null,
            ids: [products.id, bannersId],
        });
        reordered.assertStatus(200);
        reordered.assertAgainstApiSpec();
        assert.deepEqual(
            reordered.body().data.map((row: { id: number; position: number }) => [row.id, row.position]),
            [
                [products.id, 0],
                [bannersId, 1],
            ],
        );
        (await api.post("/api/v1/admin/media/folders/reorder", { parent_id: null, ids: [bannersId] })).assertStatus(422);
    });

    test("move files, filter the list by folder, and deleting a folder unfiles its files", async ({ client, assert }) => {
        const api = as(client, await createAdmin());
        const a = await file("a.webp");
        const b = await file("b.webp");
        await file("c.pdf", "application/pdf");
        const folder = (await api.post("/api/v1/admin/media/folders", { name: "بنرها" })).body().data;
        const sub = (await api.post("/api/v1/admin/media/folders", { name: "نوروز", parent_id: folder.id })).body().data;

        const moved = await api.post("/api/v1/admin/media/move", { ids: [Number(a.id), Number(b.id)], folder_id: folder.id });
        moved.assertStatus(200);
        moved.assertAgainstApiSpec();
        assert.deepEqual(moved.body().data, { moved: 2, folder_id: folder.id });
        const again = await api.post("/api/v1/admin/media/move", { ids: [Number(a.id)], folder_id: folder.id });
        assert.equal(again.body().data.moved, 0);
        await api.post("/api/v1/admin/media/move", { ids: [Number(b.id)], folder_id: sub.id });

        const inFolder = await api.get("/api/v1/admin/media", { folder: String(folder.id) });
        inFolder.assertStatus(200);
        inFolder.assertAgainstApiSpec();
        assert.deepEqual(
            inFolder.body().data.map((row: { id: number; folder_id: number }) => [row.id, row.folder_id]),
            [[Number(a.id), folder.id]],
        );
        const unfiled = await api.get("/api/v1/admin/media", { folder: "unfiled" });
        assert.deepEqual(
            unfiled.body().data.map((row: { filename: string }) => row.filename),
            ["c.pdf"],
        );

        const overview = await api.get("/api/v1/admin/media/overview");
        overview.assertStatus(200);
        overview.assertAgainstApiSpec();
        const data = overview.body().data;
        assert.include(data, { total: 3, images: 2, files: 1, unfiled: 1 });
        assert.deepEqual(
            data.folders.map((row: { name: string; media_count: number }) => [row.name, row.media_count]),
            [
                ["بنرها", 1],
                ["نوروز", 1],
            ],
        );

        (await api.delete(`/api/v1/admin/media/folders/${folder.id}`)).assertStatus(204);
        const after = (await api.get("/api/v1/admin/media/overview")).body().data;
        assert.include(after, { total: 3, unfiled: 3 });
        assert.lengthOf(after.folders, 0);

        (await api.post("/api/v1/admin/media/move", { ids: [Number(a.id)], folder_id: 999_999 })).assertStatus(404);
    });

    test("smart groups and date ranges filter the list and are counted in the overview", async ({ client, assert }) => {
        const api = as(client, await createAdmin());
        const old = await file("old.webp", "image/webp", DateTime.fromISO("2026-01-10T10:00:00Z"));
        const banner = await file("banner.webp", "image/webp", DateTime.fromISO("2026-03-05T10:00:00Z"));
        const slide = { id: "sl_one111", image: { media_id: Number(banner.id) }, alt: { fa: "بنر" } };
        await admin()
            .table("storefront_designs")
            .insert({
                tenant_id: TEST_TENANT_ID,
                template_key: "bazaar",
                draft: JSON.stringify({
                    schema: 2,
                    pages: { home: { zones: { main: [{ id: "d_hero", type: "bazaar.hero", settings: { slides: [slide] } }] } } },
                }),
                draft_revision: 1,
                draft_hash: "1".repeat(64),
                draft_updated_at: now(),
                created_at: now(),
                updated_at: now(),
            });

        const banners = await api.get("/api/v1/admin/media", { group: "banners" });
        banners.assertStatus(200);
        banners.assertAgainstApiSpec();
        assert.deepEqual(
            banners.body().data.map((row: { id: number }) => row.id),
            [Number(banner.id)],
        );
        const unused = await api.get("/api/v1/admin/media", { group: "unused" });
        assert.deepEqual(
            unused.body().data.map((row: { id: number }) => row.id),
            [Number(old.id)],
        );

        const range = await api.get("/api/v1/admin/media", {
            "filter[]": "created_at:between:2026-03-01,2026-03-31T23:59:59.999Z",
        });
        range.assertStatus(200);
        assert.deepEqual(
            range.body().data.map((row: { id: number }) => row.id),
            [Number(banner.id)],
        );
        (await api.get("/api/v1/admin/media", { group: "nope" })).assertStatus(422);

        const groups = (await api.get("/api/v1/admin/media/overview")).body().data.groups;
        assert.deepEqual(groups, {
            products: 0,
            banners: 1,
            design: 0,
            pages: 0,
            categories: 0,
            brands: 0,
            collections: 0,
            posts: 0,
            unused: 1,
        });
    });

    test("another shop's folders are a 404 and its files are never moved", async ({ client, assert }) => {
        const api = as(client, await createAdmin());
        await ensureOtherTenant();
        const [foreignFolder] = (await admin()
            .table("media_folders")
            .insert({ tenant_id: OTHER_TENANT_ID, name: "دیگری", position: 0, created_at: now(), updated_at: now() })
            .returning("id")) as Array<{ id: number }>;
        const [foreignFile] = (await admin()
            .table("media")
            .insert({
                tenant_id: OTHER_TENANT_ID,
                kind: "image",
                url: "https://media.test/other.webp",
                mime: "image/webp",
                filename: "other.webp",
                attributes: "{}",
                created_at: now(),
                updated_at: now(),
            })
            .returning("id")) as Array<{ id: number }>;
        const mine = (await api.post("/api/v1/admin/media/folders", { name: "من" })).body().data;

        (await api.patch(`/api/v1/admin/media/folders/${foreignFolder!.id}`, { name: "x" })).assertStatus(404);
        (await api.delete(`/api/v1/admin/media/folders/${foreignFolder!.id}`)).assertStatus(404);
        (
            await api.post("/api/v1/admin/media/move", { ids: [Number(foreignFile!.id)], folder_id: foreignFolder!.id })
        ).assertStatus(404);
        const moved = await api.post("/api/v1/admin/media/move", { ids: [Number(foreignFile!.id)], folder_id: mine.id });
        assert.equal(moved.body().data.moved, 0);
        const row = await admin().from("media").where("id", foreignFile!.id).first();
        assert.isNull(row.folder_id);
        await admin().from("media_folders").where("tenant_id", OTHER_TENANT_ID).delete();
        await admin().from("media").where("tenant_id", OTHER_TENANT_ID).delete();
    });
});
