import { test } from "@japa/runner";

import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createAdmin, createAttributeWithTerm } from "./helpers.js";

test.group("Catalog attributes", (group) => {
    let admin: Awaited<ReturnType<typeof createAdmin>>;
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        admin = await createAdmin();
        return cleanup;
    });

    test("attribute slug never gets a pa_ prefix (created via admin endpoint)", async ({ client, assert }) => {
        const response = await client
            .post("/api/v1/admin/attributes")
            .withGuard("api")
            .loginAs(admin)
            .json({
                code: "color",
                order_by: "menu_order",
                translations: [
                    { locale: "fa", name: "رنگ" },
                    { locale: "en", name: "Color" },
                ],
            });
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        assert.notMatch(response.body().data.code, /^pa_/);
    });

    test("creating a term under an attribute returns the new term row", async ({ client, assert }) => {
        const { attribute } = await createAttributeWithTerm({
            code: "size",
            attrFa: "سایز",
            attrEn: "Size",
            term: { fa: "اس", en: "S", slug: "s" },
        });
        const response = await client
            .post(`/api/v1/admin/attributes/${attribute.id}/terms`)
            .withGuard("api")
            .loginAs(admin)
            .json({
                menu_order: 1,
                translations: [
                    { locale: "fa", name: "ام", slug: "size-m-fa" },
                    { locale: "en", name: "M", slug: "size-m" },
                ],
            });
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.attribute_id, Number(attribute.id));
    });

    test("attribute terms list returns translated rows", async ({ client, assert }) => {
        const { attribute } = await createAttributeWithTerm({
            code: "material",
            attrFa: "متریال",
            attrEn: "Material",
            term: { fa: "پنبه", en: "Cotton", slug: "cotton" },
        });
        const response = await client
            .get(`/api/v1/attributes/${attribute.id}/terms`)
            .withGuard("api")
            .loginAs(admin)
            .header("Accept-Language", "fa");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data[0].name, "پنبه");
    });

    test("include=terms embeds every attribute's terms in one call", async ({ client, assert }) => {
        const material = await createAttributeWithTerm({
            code: "material",
            attrFa: "متریال",
            attrEn: "Material",
            term: { fa: "پنبه", en: "Cotton", slug: "cotton" },
        });
        const size = await createAttributeWithTerm({
            code: "size",
            attrFa: "سایز",
            attrEn: "Size",
            term: { fa: "بزرگ", en: "Large", slug: "large" },
        });
        const response = await client.get("/api/v1/attributes?include=terms").header("Accept-Language", "en");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const rows = response.body().data as { id: number; terms: { name: string; attribute_id: number }[] }[];
        const byId = new Map(rows.map((row) => [row.id, row]));
        assert.deepEqual(
            byId.get(Number(material.attribute.id))?.terms.map((term) => term.name),
            ["Cotton"],
        );
        assert.deepEqual(
            byId.get(Number(size.attribute.id))?.terms.map((term) => term.name),
            ["Large"],
        );

        const plain = await client.get("/api/v1/attributes").header("Accept-Language", "en");
        assert.notProperty(plain.body().data[0], "terms");
    });
});
