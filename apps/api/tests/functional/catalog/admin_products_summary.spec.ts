import { test } from "@japa/runner";

import { payloadBytes, recordStatements, requestStatements } from "#tests/helpers/statements";
import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createAdmin, createCategory, createProduct } from "./helpers.js";

/**
 * `GET /api/v1/admin/products?view=summary` (docs/performance-round-2.md, D7): the slim rows the
 * product picker, the command palette and the collection editor read, with the full list's filters.
 */
test.group("Admin products summary view", (group) => {
    let admin: Awaited<ReturnType<typeof createAdmin>>;
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        admin = await createAdmin();
        return cleanup;
    });

    test("unauthenticated GET returns 401", async ({ client }) => {
        (await client.get("/api/v1/admin/products").qs({ view: "summary" })).assertStatus(401);
    });

    test("rows carry the names and slugs of every locale, in the request's locale first", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "گوشی", slug: "گوشی" }, en: { name: "Phone", slug: "phone" } });
        const response = await client
            .get("/api/v1/admin/products")
            .qs({ view: "summary" })
            .header("Accept-Language", "en")
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const [row] = response.body().data;
        assert.equal(row.id, Number(product.id));
        assert.equal(row.name, "Phone");
        assert.equal(row.slug, "phone");
        assert.sameDeepMembers(row.translations, [
            { locale: "fa", name: "گوشی", slug: "گوشی" },
            { locale: "en", name: "Phone", slug: "phone" },
        ]);
        assert.equal(row.sku, product.sku);
        assert.equal(row.regular_price, 1_000_000);
        assert.notProperty(row, "categories");
    });

    test("the list's filters still apply", async ({ client, assert }) => {
        const matching = await createProduct({ fa: { name: "مطابق" }, en: { name: "Match" } });
        await createProduct({ fa: { name: "غیر" }, en: { name: "NoMatch" } });
        const category = await createCategory({ fa: { name: "گوشی" }, en: { name: "Phones" }, products: [matching] });
        const response = await client
            .get("/api/v1/admin/products")
            .qs({ view: "summary", category: String(category.id) })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        assert.equal(response.body().meta.total, 1);
        assert.equal(response.body().data[0].id, Number(matching.id));
    });

    test("a page of 20 reads its rows in a few statements and stays small", async ({ client, assert }) => {
        for (let i = 0; i < 20; i += 1) await createProduct({ fa: { name: `محصول ${i}` }, en: { name: `Product ${i}` } });
        await client.get("/api/v1/admin/products").qs({ view: "summary", limit: 20 }).withGuard("api").loginAs(admin);

        const { result, statements } = await recordStatements(() =>
            client.get("/api/v1/admin/products").qs({ view: "summary", limit: 20 }).withGuard("api").loginAs(admin),
        );
        result.assertStatus(200);
        assert.lengthOf(result.body().data, 20);
        const full = await recordStatements(() =>
            client.get("/api/v1/admin/products").qs({ limit: 20 }).withGuard("api").loginAs(admin),
        );
        assert.isBelow(requestStatements(statements).length, requestStatements(full.statements).length);
        assert.isAtMost(requestStatements(statements).length, 10);
        assert.isAtMost(payloadBytes(result.body()), 40 * 1024);
    });
});
