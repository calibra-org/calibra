import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { taxonomyList } from "./taxonomy_list";
import { taxonomyUpsert } from "./taxonomy_upsert";

describe("taxonomy_list", () => {
    it("lists categories with the search sent to the API", async () => {
        const api = stubApi({
            "admin.categories.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ q: "کیف", page: 1, limit: 20 });
                return {
                    data: [{ id: 3, name: "کیف", slug: "kif", parent_id: null, used_count: 12, menu_order: 1 }],
                    meta: { total: 1, lastPage: 1 },
                };
            },
        });
        const out = await runOk(taxonomyList, { kind: "category", query: "کیف" }, makeCtx(api));
        expect(out.items).toEqual([{ id: 3, name: "کیف", slug: "kif", parent_id: null, count: 12, position: 1 }]);
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/products/categories");
    });

    it("lists an attribute's terms and filters shipping classes locally", async () => {
        const api = stubApi({
            "admin.terms.index": { data: [{ id: 5, attribute_id: 2, name: "قرمز", slug: "red" }], meta: { total: 1 } },
            "admin.shippingClasses.index": (request: ApiRequest) => {
                expect(request.query?.q).toBeUndefined();
                return {
                    data: [
                        { id: 1, slug: "heavy", name: "سنگين" },
                        { id: 2, slug: "light", name: "سبک" },
                    ],
                    meta: { total: 2 },
                };
            },
        });
        const terms = await runOk(taxonomyList, { kind: "attribute_term", attribute_id: 2 }, makeCtx(api));
        expect(api.calls[0]!.path).toBe("/api/v1/admin/attributes/2/terms");
        expect(terms.items[0]).toMatchObject({ id: 5, attribute_id: 2 });
        const classes = await runOk(taxonomyList, { kind: "shipping_class", query: "سنگین" }, makeCtx(api));
        expect(classes.items.map((item: { id: number }) => item.id)).toEqual([1]);
    });

    it("needs attribute_id for terms", async () => {
        await expect(taxonomyList.handler({ kind: "attribute_term" }, makeCtx(stubApi({})))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "attribute_id" },
        });
    });
});

describe("taxonomy_upsert", () => {
    it("creates a category under a parent with the Persian translation", async () => {
        const api = stubApi({
            "admin.categories.store": (request: ApiRequest) => {
                expect(request.body).toEqual({ translations: [{ locale: "fa", name: "کوله" }], parent_id: 3 });
                return { data: { id: 9, name: "کوله", slug: "کوله", parent_id: 3 } };
            },
        });
        const out = await runOk(
            taxonomyUpsert,
            { kind: "category", name: "کوله", parent_id: 3, request_id: "create-cat-1" },
            makeCtx(api),
        );
        expect(out).toMatchObject({ item: { id: 9, parent_id: 3 }, created: true, shop: { slug: "volta" } });
    });

    it("renames a tag keeping its stored slug and description", async () => {
        const api = stubApi({
            "admin.tags.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ "filter[]": ["id:eq:4"] });
                return {
                    data: [
                        {
                            id: 4,
                            name: "حراج",
                            translations: [{ locale: "fa", name: "حراج", slug: "sale", description: "ویژه" }],
                        },
                    ],
                };
            },
            "admin.tags.patch": (request: ApiRequest) => {
                expect(request).toMatchObject({ method: "PATCH", path: "/api/v1/admin/tags/4" });
                expect(request.body).toEqual({
                    translations: [{ locale: "fa", name: "تخفیف", slug: "sale", description: "ویژه" }],
                });
                return { data: { id: 4, name: "تخفیف", slug: "sale" } };
            },
        });
        const out = await runOk(taxonomyUpsert, { kind: "tag", id: 4, name: "تخفیف" }, makeCtx(api));
        expect(out).toMatchObject({ item: { id: 4, name: "تخفیف" }, created: false });
    });

    it("needs an ASCII code to create an attribute", async () => {
        await expect(taxonomyUpsert.handler({ kind: "attribute", name: "رنگ" }, makeCtx(stubApi({})))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "slug" },
        });
        const api = stubApi({
            "admin.attributes.store": (request: ApiRequest) => {
                expect(request.body).toEqual({ translations: [{ locale: "fa", name: "رنگ" }], code: "color" });
                return { data: { id: 2, code: "color", translations: [{ locale: "fa", name: "رنگ" }] } };
            },
        });
        const out = await runOk(taxonomyUpsert, { kind: "attribute", name: "رنگ", slug: "color" }, makeCtx(api));
        expect(out.item).toMatchObject({ id: 2, name: "رنگ", slug: "color" });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/products/attributes/2");
    });

    it("maps a DLP refusal to FIELD_NOT_ALLOWED", async () => {
        const api = stubApi({
            "admin.brands.store": () => {
                throw mapApiError(
                    {
                        status: 422,
                        body: {
                            errors: [{ code: "E_MCP_FIELD_FORBIDDEN", field: "translations.0.description", reason: "link" }],
                        },
                    },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            taxonomyUpsert.handler({ kind: "brand", name: "ولتا", description: "example.com" }, makeCtx(api)),
        ).rejects.toMatchObject({ payload: { code: "FIELD_NOT_ALLOWED" } });
    });
});
