import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createAdmin, createProduct } from "./helpers.js";

/**
 * The richer catalog content (key features, warranty, spec groups, review pros/cons, swatch hex,
 * related ids, the `include` list filter): written through the admin product API, read back on the
 * admin + storefront payloads, and validated against the OpenAPI spec.
 */
test.group("Rich catalog fields", (group) => {
    let admin: Awaited<ReturnType<typeof createAdmin>>;
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        admin = await createAdmin();
        return cleanup;
    });

    test("admin PATCH writes key features, warranty and spec groups; an editor that omits them keeps them", async ({
        client,
        assert,
    }) => {
        const p = await createProduct({ fa: { name: "گوشی", slug: "rich-fa" }, en: { name: "Phone", slug: "rich-en" } });
        const first = await client
            .patch(`/api/v1/admin/products/${p.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({
                translations: [
                    { locale: "fa", name: "گوشی", key_features: [" صفحه ۶.۱ اینچ ", "باتری ۵۰۰۰"], warranty: "گارانتی ۱۸ ماهه" },
                ],
                custom_attributes: [{ name: "پردازنده", values: ["A18"], group_name: "سخت‌افزار", position: 0 }],
            });
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        const fa = first.body().data.translations.find((t: { locale: string }) => t.locale === "fa");
        assert.deepEqual(fa.key_features, ["صفحه ۶.۱ اینچ", "باتری ۵۰۰۰"]);
        assert.equal(fa.warranty, "گارانتی ۱۸ ماهه");
        assert.equal(first.body().data.custom_attributes[0].group_name, "سخت‌افزار");

        const second = await client
            .patch(`/api/v1/admin/products/${p.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({
                translations: [{ locale: "fa", name: "گوشی تازه" }],
                custom_attributes: [
                    { id: first.body().data.custom_attributes[0].id, name: "پردازنده", values: ["A18 Pro"], position: 0 },
                ],
            });
        second.assertStatus(200);
        const faAfter = second.body().data.translations.find((t: { locale: string }) => t.locale === "fa");
        assert.equal(faAfter.name, "گوشی تازه");
        assert.deepEqual(faAfter.key_features, ["صفحه ۶.۱ اینچ", "باتری ۵۰۰۰"]);
        assert.equal(faAfter.warranty, "گارانتی ۱۸ ماهه");
        assert.equal(second.body().data.custom_attributes[0].group_name, "سخت‌افزار");
    });

    test("rejects spec values over 1,000 characters and more than 20 key features", async ({ client }) => {
        const p = await createProduct({ fa: { name: "الف", slug: "limits-fa" }, en: { name: "A", slug: "limits-en" } });
        const tooLong = await client
            .patch(`/api/v1/admin/products/${p.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ custom_attributes: [{ name: "x", values: ["y".repeat(1001)] }] });
        tooLong.assertStatus(422);
        const tooMany = await client
            .patch(`/api/v1/admin/products/${p.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ translations: [{ locale: "fa", name: "الف", key_features: Array.from({ length: 21 }, (_, i) => `f${i}`) }] });
        tooMany.assertStatus(422);
    });

    test("storefront detail exposes key features, warranty, grouped specs and published related ids", async ({
        client,
        assert,
    }) => {
        const p = await createProduct({ fa: { name: "اصلی", slug: "main-fa" }, en: { name: "Main", slug: "main-en" } });
        const related = await createProduct({ fa: { name: "مرتبط", slug: "rel-fa" }, en: { name: "Related", slug: "rel-en" } });
        const draft = await createProduct({ fa: { name: "پیش‌نویس", slug: "draft-fa" }, en: { name: "Draft", slug: "draft-en" } });
        await db.from("products").where("id", Number(draft.id)).update({ status: "draft" });
        await db
            .from("product_translations")
            .where({ product_id: p.id, locale: "fa" })
            .update({ key_features: JSON.stringify(["سبک"]), warranty: "۱۲ ماه" });
        await db
            .table("product_custom_attributes")
            .insert({ product_id: p.id, name: "وزن", values: JSON.stringify(["170 گرم"]), group_name: "کلی", position: 0 });
        await db.table("product_cross_sells").insert([
            { product_id: p.id, related_product_id: related.id, position: 0 },
            { product_id: p.id, related_product_id: draft.id, position: 1 },
        ]);
        await db.table("product_upsells").insert({ product_id: p.id, related_product_id: related.id, position: 0 });

        const response = await client.get("/api/v1/products/main-fa").header("Accept-Language", "fa");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.deepEqual(data.key_features, ["سبک"]);
        assert.equal(data.warranty, "۱۲ ماه");
        assert.deepEqual(
            data.custom_attributes.map((c: { name: string; group_name: string | null }) => [c.name, c.group_name]),
            [["وزن", "کلی"]],
        );
        assert.deepEqual(data.related_product_ids, [Number(related.id)]);

        const english = await client.get("/api/v1/products/main-en").header("Accept-Language", "en");
        english.assertStatus(200);
        assert.deepEqual(english.body().data.key_features, []);
        assert.isNull(english.body().data.warranty);
    });

    test("GET /products?include= limits the list to the given ids", async ({ client, assert }) => {
        const a = await createProduct({ fa: { name: "یک", slug: "inc-a" }, en: { name: "A", slug: "inc-a-en" } });
        await createProduct({ fa: { name: "دو", slug: "inc-b" }, en: { name: "B", slug: "inc-b-en" } });
        const c = await createProduct({ fa: { name: "سه", slug: "inc-c" }, en: { name: "C", slug: "inc-c-en" } });
        const response = await client.get(`/api/v1/products?include=${c.id},${a.id},abc,-4`);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.sameMembers(
            response.body().data.map((p: { id: number }) => p.id),
            [Number(a.id), Number(c.id)],
        );
        const all = await client.get("/api/v1/products?include=");
        assert.lengthOf(all.body().data, 3);
    });

    test("review payloads carry title, pros, cons, recommendation and helpful counts", async ({ client, assert }) => {
        const p = await createProduct({ fa: { name: "نقد", slug: "review-fa" }, en: { name: "Review", slug: "review-en" } });
        await db.table("product_reviews").insert({
            product_id: p.id,
            reviewer_name: "آرش",
            reviewer_email: "a@example.test",
            body: "خوب است",
            rating: 4,
            status: "approved",
            title: "ارزش خرید",
            pros: JSON.stringify(["باتری"]),
            cons: JSON.stringify(["گرم می‌شود"]),
            recommended: true,
            likes_count: 7,
            dislikes_count: 1,
        });
        const storefront = await client.get(`/api/v1/products/${p.id}/reviews`);
        storefront.assertStatus(200);
        storefront.assertAgainstApiSpec();
        const review = storefront.body().data[0];
        assert.equal(review.title, "ارزش خرید");
        assert.deepEqual(review.pros, ["باتری"]);
        assert.deepEqual(review.cons, ["گرم می‌شود"]);
        assert.isTrue(review.recommended);
        assert.equal(review.likes_count, 7);

        const adminList = await client.get("/api/v1/admin/reviews").withGuard("api").loginAs(admin);
        adminList.assertStatus(200);
        adminList.assertAgainstApiSpec();
        assert.equal(adminList.body().data[0].dislikes_count, 1);
    });

    test("attribute terms expose their swatch colour", async ({ client, assert }) => {
        const [attribute] = await db.table("product_attributes").returning("id").insert({ code: "color", attributes: {} });
        await db.table("product_attribute_translations").insert({ attribute_id: attribute.id, locale: "fa", name: "رنگ" });
        const [blue] = await db
            .table("product_attribute_terms")
            .returning("id")
            .insert({ attribute_id: attribute.id, attributes: { color_hex: "#0000FF" } });
        const [plain] = await db
            .table("product_attribute_terms")
            .returning("id")
            .insert({ attribute_id: attribute.id, attributes: { color_hex: "blue" } });
        await db.table("product_attribute_term_translations").insert([
            { term_id: blue.id, locale: "fa", name: "آبی", slug: "blue" },
            { term_id: plain.id, locale: "fa", name: "نامعتبر", slug: "invalid" },
        ]);
        const response = await client.get(`/api/v1/attributes/${attribute.id}/terms`).header("Accept-Language", "fa");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const byName = Object.fromEntries(
            response.body().data.map((t: { name: string; color_hex: string | null }) => [t.name, t.color_hex]),
        );
        assert.equal(byName["آبی"], "#0000ff");
        assert.isNull(byName["نامعتبر"]);
    });
});
