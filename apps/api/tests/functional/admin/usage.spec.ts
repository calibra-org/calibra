import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { UserFactory } from "#database/factories/user_factory";
import Media from "#models/media";
import Product from "#models/product";
import ProductImportError from "#models/product_import_error";
import { createImportAdmin, truncateImportTables, writeTempCsv } from "#tests/helpers/product_imports";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const ENDPOINT = "/api/v1/admin/usage";
const PRODUCTS = "/api/v1/admin/products";
const admin = () => db.connection("postgres_admin");
const owner = () => UserFactory.apply("owner").create();
const body = (n: number) => ({
    type: "simple",
    status: "draft",
    translations: [{ locale: "fa", name: `محصول ${n}`, slug: `usage-${n}` }],
});

/** Puts caps on the test shop's plan and returns how to take them off again. */
async function cap(limits: Record<string, number>): Promise<() => Promise<void>> {
    const { plan_id: id } = await admin().from("tenants").where("id", TEST_TENANT_ID).select("plan_id").firstOrFail();
    const before = await admin().from("plans").where("id", id).select("limits").firstOrFail();
    await admin()
        .from("plans")
        .where("id", id)
        .update({ limits: JSON.stringify(limits) });
    return async () => {
        await admin()
            .from("plans")
            .where("id", id)
            .update({ limits: JSON.stringify(before.limits) });
    };
}

test.group("Admin / plan usage", (group) => {
    group.each.setup(async () => {
        await (
            await testUtils.db().truncate()
        )();
        await truncateImportTables();
    });

    test("401 signed out, and any member reads the meters", async ({ client, assert, cleanup }) => {
        cleanup(await cap({ max_products: 3, max_storage_bytes: 1000 }));
        (await client.get(ENDPOINT)).assertStatus(401);
        await Product.createMany([{ type: "simple" }, { type: "simple" }]);
        await Media.create({
            kind: "image",
            url: "https://x.test/a.webp",
            mime: "image/webp",
            sizeBytes: 400,
            filename: "a.webp",
        });
        const res = await client.get(ENDPOINT).loginAs(await UserFactory.apply("staff").create());
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepInclude(res.body().data, {
            products: { used: 2, limit: 3 },
            storage_bytes: { used: 400, limit: 1000 },
            orders_this_month: { used: 0, limit: null },
        });
    });

    test("at the product cap, adding stops and editing does not", async ({ client, assert, cleanup }) => {
        cleanup(await cap({ max_products: 2 }));
        const user = await owner();
        const first = await client.post(PRODUCTS).json(body(1)).loginAs(user);
        first.assertStatus(201);
        const id = first.body().data.id;
        const over = await client
            .post(`${PRODUCTS}/batch`)
            .json({ create: [body(2), body(3)] })
            .loginAs(user);
        over.assertStatus(403);
        assert.equal(over.body().errors[0].code, "E_PLAN_PRODUCTS");
        assert.equal(over.body().errors[0].limit, 2);
        (await client.post(PRODUCTS).json(body(4)).loginAs(user)).assertStatus(201);

        const trashed = await Product.create({ type: "simple", deletedAt: DateTime.now() });
        for (const request of [
            client.post(PRODUCTS).json(body(5)),
            client.post(`${PRODUCTS}/${id}/duplicate`),
            client.post(`${PRODUCTS}/${trashed.id}/restore`),
            client.post(`${PRODUCTS}/restore`).json({ ids: [Number(trashed.id)] }),
        ]) {
            const res = await request.loginAs(user);
            res.assertStatus(403);
            assert.equal(res.body().errors[0].code, "E_PLAN_PRODUCTS");
        }
        (await client.patch(`${PRODUCTS}/${id}`).json({ status: "publish" }).loginAs(user)).assertStatus(200);
    });

    test("an import creates up to the cap and names the rest", async ({ client, assert, cleanup }) => {
        cleanup(await cap({ max_products: 2 }));
        const user = await createImportAdmin();
        const path = await writeTempCsv("cap.csv", "sku,name,regular_price\ncap-1,A,1000\ncap-2,B,1000\ncap-3,C,1000\n");
        const upload = await client.post(`${PRODUCTS}/import/upload`).loginAs(user).file("file", path);
        const importId = upload.body().data.id;
        const { runImport } = await import("#services/product_import/import_runner");
        const { runInTestTenant } = await import("#tests/helpers/tenant");
        await runInTestTenant(() => runImport({ importId, locale: "fa" }));
        assert.lengthOf(await Product.query().whereNull("deleted_at"), 2);
        const errors = await ProductImportError.query().where("import_id", importId);
        assert.deepEqual(
            errors.map((row) => row.code),
            ["plan_limit"],
        );
    });

    test("full storage refuses an upload", async ({ client, assert, cleanup }) => {
        cleanup(await cap({ max_storage_bytes: 500 }));
        const user = await owner();
        const upload = () =>
            client.post("/api/v1/admin/media").loginAs(user).file("file", Buffer.from("a,b\n1,2\n"), { filename: "a.csv" });
        const first = await upload();
        assert.equal(first.status(), 201, JSON.stringify(first.body()));
        await Media.create({
            kind: "image",
            url: "https://x.test/b.webp",
            mime: "image/webp",
            sizeBytes: 500,
            filename: "b.webp",
        });
        const res = await upload();
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_PLAN_STORAGE");
    });
});
