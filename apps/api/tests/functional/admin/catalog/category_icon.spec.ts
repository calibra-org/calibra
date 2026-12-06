import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import AdminAuditLog from "#models/admin_audit_log";
import Customer from "#models/customer";
import ProductCategory from "#models/product_category";
import { makeUser } from "#tests/helpers/members";

async function createAdmin(email = "admin@category-icon.test") {
    const user = await makeUser({ email, passwordHash: "Passw0rd1!", role: "owner", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return user;
}

async function resetState() {
    await db.rawQuery(`TRUNCATE TABLE "admin_audit_log" RESTART IDENTITY CASCADE`);
    await db.rawQuery(`TRUNCATE TABLE "product_category_translations" RESTART IDENTITY CASCADE`);
    await db.rawQuery(`TRUNCATE TABLE "product_categories" RESTART IDENTITY CASCADE`);
    await db.rawQuery(`TRUNCATE TABLE "users" RESTART IDENTITY CASCADE`);
}

type CategoryBody = { data: { id: number; icon: string | null } };

test.group("admin categories — lucide icon", (group) => {
    group.each.setup(async () => {
        await resetState();
    });

    test("create stores the icon and the admin + storefront payloads expose it", async ({ client, assert }) => {
        const admin = await createAdmin();
        const create = await client
            .post("/api/v1/admin/categories")
            .json({ icon: "gamepad-2", translations: [{ locale: "fa", name: "کنسول بازی", slug: "console" }] })
            .withGuard("api")
            .loginAs(admin);
        create.assertStatus(201);
        create.assertAgainstApiSpec();
        const created = create.body() as CategoryBody;
        assert.equal(created.data.icon, "gamepad-2");

        const show = await client.get(`/api/v1/admin/categories/${created.data.id}`).withGuard("api").loginAs(admin);
        show.assertStatus(200);
        show.assertAgainstApiSpec();
        assert.equal((show.body() as CategoryBody).data.icon, "gamepad-2");

        const list = await client.get("/api/v1/admin/categories").withGuard("api").loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const rows = (list.body() as { data: Array<{ id: number; icon: string | null }> }).data;
        assert.equal(rows.find((row) => row.id === created.data.id)?.icon, "gamepad-2");

        const storefront = await client.get("/api/v1/categories").header("Accept-Language", "fa");
        storefront.assertStatus(200);
        storefront.assertAgainstApiSpec();
        const shopRows = (storefront.body() as { data: Array<{ id: number; icon: string | null }> }).data;
        assert.equal(shopRows.find((row) => row.id === created.data.id)?.icon, "gamepad-2");
    });

    test("create without an icon stores null", async ({ client, assert }) => {
        const admin = await createAdmin();
        const create = await client
            .post("/api/v1/admin/categories")
            .json({ translations: [{ locale: "fa", name: "بدون آیکون" }] })
            .withGuard("api")
            .loginAs(admin);
        create.assertStatus(201);
        assert.isNull((create.body() as CategoryBody).data.icon);
    });

    test("PATCH sets, keeps (omitted) and clears (null) the icon", async ({ client, assert }) => {
        const admin = await createAdmin();
        const create = await client
            .post("/api/v1/admin/categories")
            .json({ translations: [{ locale: "fa", name: "موبایل" }] })
            .withGuard("api")
            .loginAs(admin);
        const id = (create.body() as CategoryBody).data.id;

        const set = await client
            .patch(`/api/v1/admin/categories/${id}`)
            .json({ icon: "Smartphone " })
            .withGuard("api")
            .loginAs(admin);
        set.assertStatus(200);
        set.assertAgainstApiSpec();
        assert.equal((set.body() as CategoryBody).data.icon, "smartphone", "trimmed and lower-cased");

        const keep = await client.patch(`/api/v1/admin/categories/${id}`).json({ menu_order: 3 }).withGuard("api").loginAs(admin);
        keep.assertStatus(200);
        assert.equal((keep.body() as CategoryBody).data.icon, "smartphone");

        const clear = await client.patch(`/api/v1/admin/categories/${id}`).json({ icon: null }).withGuard("api").loginAs(admin);
        clear.assertStatus(200);
        assert.isNull((clear.body() as CategoryBody).data.icon);
        const row = await ProductCategory.findOrFail(id);
        assert.isNull(row.icon);
    });

    test("an unknown or alias icon name is a localized 422 and nothing is written", async ({ client, assert }) => {
        const admin = await createAdmin();
        const create = await client
            .post("/api/v1/admin/categories")
            .header("Accept-Language", "en")
            .json({ icon: "not-a-real-icon", translations: [{ locale: "fa", name: "نامعتبر" }] })
            .withGuard("api")
            .loginAs(admin);
        create.assertStatus(422);
        const errors = (create.body() as { errors: Array<{ field: string; rule: string; message: string }> }).errors;
        assert.deepInclude(
            errors.map(({ field, rule }) => ({ field, rule })),
            { field: "icon", rule: "lucide_icon" },
        );
        assert.equal(errors.find((e) => e.field === "icon")?.message, "The selected icon is not a known lucide icon.");
        assert.lengthOf(await ProductCategory.all(), 0);

        const seeded = await client
            .post("/api/v1/admin/categories")
            .json({ translations: [{ locale: "fa", name: "دسته" }] })
            .withGuard("api")
            .loginAs(admin);
        const id = (seeded.body() as CategoryBody).data.id;
        /** `alarm-check` is a deprecated lucide alias of `alarm-clock-check`: only canonical names are stored. */
        const alias = await client
            .patch(`/api/v1/admin/categories/${id}`)
            .json({ icon: "alarm-check" })
            .withGuard("api")
            .loginAs(admin);
        alias.assertStatus(422);
        const fa = await client
            .patch(`/api/v1/admin/categories/${id}`)
            .json({ icon: "x".repeat(65) })
            .withGuard("api")
            .loginAs(admin);
        fa.assertStatus(422);
    });

    test("create, update and delete are audited", async ({ client, assert }) => {
        const admin = await createAdmin();
        const create = await client
            .post("/api/v1/admin/categories")
            .json({ icon: "laptop", translations: [{ locale: "fa", name: "لپ تاپ" }] })
            .withGuard("api")
            .loginAs(admin);
        const id = (create.body() as CategoryBody).data.id;
        await client.patch(`/api/v1/admin/categories/${id}`).json({ icon: "monitor" }).withGuard("api").loginAs(admin);
        await client.delete(`/api/v1/admin/categories/${id}`).withGuard("api").loginAs(admin);

        const rows = await AdminAuditLog.query().where("entity_kind", "product_category").orderBy("id", "asc");
        assert.deepEqual(
            rows.map((row) => row.action),
            ["categories.create", "categories.update", "categories.delete"],
        );
        assert.isTrue(rows.every((row) => Number(row.entityId) === id && Number(row.actorUserId) === Number(admin.id)));
        const [created, updated] = rows.map((row) => row.payload as { icon?: string; locales?: string[] });
        assert.equal(created!.icon, "laptop");
        assert.deepEqual(created!.locales, ["fa"]);
        assert.equal(updated!.icon, "monitor");
    });

    test("unauthenticated writes are 401", async ({ client }) => {
        const response = await client
            .post("/api/v1/admin/categories")
            .json({ icon: "laptop", translations: [{ locale: "fa", name: "لپ تاپ" }] });
        response.assertStatus(401);
    });
});
