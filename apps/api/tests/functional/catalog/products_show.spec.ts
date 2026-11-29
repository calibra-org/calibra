import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createProduct } from "./helpers.js";

test.group("GET /api/v1/products/:slug", (group) => {
    group.each.setup(async () => truncateAndCleanup());

    test("resolves a single product by its localized fa slug", async ({ client, assert }) => {
        await createProduct({
            fa: { name: "گوشی سامسونگ", slug: "گوشی-سامسونگ-show" },
            en: { name: "Samsung Phone", slug: "samsung-phone-show" },
        });
        const response = await client.get("/api/v1/products/گوشی-سامسونگ-show").header("Accept-Language", "fa");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.name, "گوشی سامسونگ");
        assert.equal(response.body().data.slug, "گوشی-سامسونگ-show");
    });

    test("resolves the same product by its en slug under Accept-Language: en", async ({ client, assert }) => {
        await createProduct({
            fa: { name: "گوشی شو", slug: "guo-shi-show" },
            en: { name: "Show Phone", slug: "show-phone" },
        });
        const response = await client.get("/api/v1/products/show-phone").header("Accept-Language", "en");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.name, "Show Phone");
    });

    test("returns 404 when the slug is requested under the wrong locale", async ({ client }) => {
        await createProduct({
            fa: { name: "فقط فا", slug: "faqat-fa" },
            en: { name: "Only En", slug: "only-en" },
        });
        const response = await client.get("/api/v1/products/faqat-fa").header("Accept-Language", "en");
        response.assertStatus(404);
    });

    test("a numeric ref that matches no slug resolves by product id (language switch)", async ({ client, assert }) => {
        const p = await createProduct({ fa: { name: "شناسه", slug: "shenase" }, en: { name: "By Id", slug: "by-id" } });
        const response = await client.get(`/api/v1/products/${Number(p.id)}`).header("Accept-Language", "en");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.slug, "by-id");
        const missing = await client.get("/api/v1/products/999999").header("Accept-Language", "en");
        missing.assertStatus(404);
    });

    test("returns 404 for a soft-deleted product", async ({ client }) => {
        const p = await createProduct({ fa: { name: "حذف شده", slug: "deleted" }, en: { name: "Deleted", slug: "deleted-en" } });
        p.deletedAt = DateTime.utc();
        await p.save();
        const response = await client.get("/api/v1/products/deleted-en").header("Accept-Language", "en");
        response.assertStatus(404);
    });
});
