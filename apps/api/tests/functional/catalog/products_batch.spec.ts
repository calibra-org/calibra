import { test } from "@japa/runner";

import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createCategory, createProduct } from "./helpers.js";

/** `?q=…&q=…` for a list of `GET /products` query strings. */
function batchQuery(queries: string[]): string {
    return queries.map((query) => `q=${encodeURIComponent(query)}`).join("&");
}

test.group("GET /api/v1/products/batch", (group) => {
    group.each.setup(async () => truncateAndCleanup());

    test("answers every list in request order, the same as the single endpoint", async ({ client, assert }) => {
        const phone = await createProduct({ fa: { name: "گوشی", slug: "phone-fa" }, en: { name: "Phone", slug: "phone" } });
        const laptop = await createProduct({ fa: { name: "لپ‌تاپ", slug: "laptop-fa" }, en: { name: "Laptop", slug: "laptop" } });
        await createCategory({
            fa: { name: "گوشی", slug: "phones-fa" },
            en: { name: "Phones", slug: "phones" },
            products: [phone],
        });
        await createCategory({
            fa: { name: "لپ‌تاپ", slug: "laptops-fa" },
            en: { name: "Laptops", slug: "laptops" },
            products: [laptop],
        });

        const queries = ["category=laptops&limit=12", "category=phones&limit=12", "limit=1"];
        const response = await client.get(`/api/v1/products/batch?${batchQuery(queries)}`).header("Accept-Language", "en");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const lists = response.body().data as { data: { id: number }[]; meta: { total: number } }[];
        assert.lengthOf(lists, 3);
        assert.deepEqual(
            lists[0]!.data.map((p) => p.id),
            [Number(laptop.id)],
        );
        assert.deepEqual(
            lists[1]!.data.map((p) => p.id),
            [Number(phone.id)],
        );
        assert.equal(lists[2]!.meta.total, 2);
        assert.lengthOf(lists[2]!.data, 1);

        for (const [index, query] of queries.entries()) {
            const single = await client.get(`/api/v1/products?${query}`).header("Accept-Language", "en");
            assert.deepEqual(lists[index], single.body());
        }
    });

    test("one q is a one-entry batch", async ({ client, assert }) => {
        await createProduct({ fa: { name: "الف", slug: "alef" }, en: { name: "Alpha", slug: "alpha" } });
        const response = await client.get(`/api/v1/products/batch?${batchQuery(["limit=5"])}`);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.lengthOf(response.body().data, 1);
        assert.equal(response.body().data[0].meta.total, 1);
    });

    test("ignores search inside a batch entry (search lists are never batched)", async ({ client, assert }) => {
        await createProduct({ fa: { name: "الف", slug: "alef" }, en: { name: "Alpha", slug: "alpha" } });
        await createProduct({ fa: { name: "ب", slug: "ba" }, en: { name: "Beta", slug: "beta" } });
        const response = await client
            .get(`/api/v1/products/batch?${batchQuery(["search=Alpha&limit=5"])}`)
            .header("Accept-Language", "en");
        response.assertStatus(200);
        assert.equal(response.body().data[0].meta.total, 2);
    });

    test("refuses no q and more than 16", async ({ client }) => {
        const none = await client.get("/api/v1/products/batch");
        none.assertStatus(422);
        none.assertAgainstApiSpec();
        const many = await client.get(`/api/v1/products/batch?${batchQuery(Array.from({ length: 17 }, () => "limit=1"))}`);
        many.assertStatus(422);
    });

    test("is not mistaken for a product slug", async ({ client }) => {
        await createProduct({ fa: { name: "دسته", slug: "batch" }, en: { name: "Batch", slug: "batch-en" } });
        const response = await client.get(`/api/v1/products/batch?${batchQuery(["limit=1"])}`);
        response.assertStatus(200);
        response.assertBodyContains({ data: [{ meta: { total: 1 } }] });
    });
});
