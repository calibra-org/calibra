import { describe, expect, it, test } from "vitest";

import { absoluteHref, externalHref } from "./external";
import { defineListRoute, defineRoute, type RouteParams, scopeFilter, sheetsHref } from "./route";
import { parseSheetStack } from "./sheets";
import { findRoute, flattenRoutes } from "./table";
import { parseTableViewQuery } from "./table-view/serialize";

describe("params", () => {
    it("infers the parameter names from the template", () => {
        const one: RouteParams<"/orders/:id/invoice"> = { id: 7 };
        const two: RouteParams<"/a/:first/b/:second"> = { first: 1, second: "x" };
        expect(one.id).toBe(7);
        expect(Object.keys(two)).toEqual(["first", "second"]);
        expect(defineRoute("/a/:first/b/:second").params).toEqual(["first", "second"]);
    });

    it("refuses a missing, a misnamed or an absent parameter", () => {
        const detail = defineRoute("/products/:id");
        // @ts-expect-error -- `id` is required
        expect(() => detail.generate({})).toThrow(/missing its "id"/);
        // @ts-expect-error -- `slug` is not a parameter of the template
        expect(() => detail.generate({ slug: "x" })).toThrow(/missing its "id"/);
        // @ts-expect-error -- a parameterised route takes its parameters
        expect(() => detail.generate()).toThrow(/missing its "id"/);
    });

    it("takes no parameters for a static template", () => {
        const list = defineRoute("/coupons");
        expect(list.generate()).toBe("/coupons");
        expect(list.generate(undefined)).toBe("/coupons");
        // @ts-expect-error -- a static template takes no parameters
        expect(list.generate({ id: 1 })).toBe("/coupons");
    });
});

describe("generate", () => {
    it("fills each parameter into exactly one encoded segment", () => {
        const edit = defineRoute("/pages/:id/edit");
        expect(edit.generate({ id: 12 })).toBe("/pages/12/edit");
        expect(edit.generate({ id: "a b" })).toBe("/pages/a%20b/edit");
        expect(edit.generate({ id: "a/b" })).toBe("/pages/a%2Fb/edit");
        expect(edit.generate({ id: "x?y=1#z" })).toBe("/pages/x%3Fy%3D1%23z/edit");
        expect(edit.generate({ id: "گوشی" })).toBe(`/pages/${encodeURIComponent("گوشی")}/edit`);
    });

    test.each([[""], ["."], [".."]])("refuses %j as a parameter value", (value) => {
        expect(() => defineRoute("/products/:id").generate({ id: value })).toThrow();
    });

    it("uses the table's encoder, and refuses one that lets a separator through", () => {
        const keepLetters = defineRoute("/product/:slug", { encode: (value) => value.replaceAll(" ", "%20") });
        expect(keepLetters.generate({ slug: "گوشی سامسونگ" })).toBe("/product/گوشی%20سامسونگ");
        const leaky = defineRoute("/product/:slug", { encode: (value) => value });
        expect(() => leaky.generate({ slug: "a/b" })).toThrow(/one segment/);
        expect(() => leaky.generate({ slug: "a?b" })).toThrow(/one segment/);
    });

    it("keeps the root as the root", () => {
        expect(defineRoute("/").generate()).toBe("/");
        expect(defineRoute("/").generate(undefined, { next: "/x" })).toBe("/?next=%2Fx");
    });

    it("refuses a malformed template", () => {
        // @ts-expect-error -- a template is rooted
        expect(() => defineRoute("coupons")).toThrow(/starts with/);
        expect(() => defineRoute("/coupons/")).toThrow(/trailing/);
        expect(() => defineRoute("/coupons?x=1")).toThrow(/query/);
        expect(() => defineRoute("/a/:id/b/:id")).toThrow(/each parameter once/);
        expect(() => defineRoute("/a/:")).toThrow(/names every/);
    });
});

describe("query search", () => {
    const list = defineRoute("/analytics/revenue");

    it("writes a record in insertion order, dropping undefined, null and empty values", () => {
        expect(list.generate(undefined, { range: "30d", compare: undefined, q: "", x: null, n: 2, on: true })).toBe(
            "/analytics/revenue?range=30d&n=2&on=true",
        );
        expect(list.generate(undefined, { ids: [1, 2] })).toBe("/analytics/revenue?ids=1%2C2");
        expect(list.generate(undefined, {})).toBe("/analytics/revenue");
    });

    it("keeps a URLSearchParams' repeated keys", () => {
        const search = new URLSearchParams([
            ["a", "1"],
            ["a", "2"],
        ]);
        expect(list.generate(undefined, search)).toBe("/analytics/revenue?a=1&a=2");
    });

    it("writes a sheet stack last and readable, and it parses back", () => {
        const categories = defineRoute("/products/categories");
        const href = categories.generate(undefined, { sheets: [{ sheet: "taxonomy.detail", entity: "category:3" }] });
        expect(href).toBe("/products/categories?sheets=taxonomy.detail~category:3");
        const url = new URL(href, "http://x.test");
        expect(parseSheetStack(url.searchParams.get("sheets") ?? "")).toEqual([
            { sheet: "taxonomy.detail", entity: "category:3" },
        ]);
        expect(
            sheetsHref([
                { sheet: "orders.preview", entity: "42" },
                { sheet: "taxonomy.detail", entity: "brand:7" },
            ]),
        ).toBe("?sheets=orders.preview~42,taxonomy.detail~brand:7");
        expect(sheetsHref([])).toBe("");
    });
});

describe("table search", () => {
    const reviews = defineListRoute("/products/reviews");

    it("speaks the TableView grammar, never a bare record param", () => {
        const href = reviews.generate(undefined, { filter: [scopeFilter("product_id", 1133)] });
        expect(href).toBe("/products/reviews?filter%5B%5D=product_id%3Ain%3A1133");
    });

    test.each([
        ["a scope", { filter: [scopeFilter("product_id", 12)] }],
        [
            "a facet and a sort",
            {
                filter: [{ field: "rating", op: "in" as const, value: [4, 5] }],
                sort: [{ field: "created_at", dir: "desc" as const }],
            },
        ],
        ["an OR group", { filterOr: [{ field: "status", op: "eq" as const, value: "draft" }] }],
        ["a date range", { filter: [{ field: "created_at", op: "between" as const, value: ["2026-01-01", "2026-02-01"] }] }],
        ["a page", { page: 3, limit: 50 }],
    ])("%s round-trips through the list's parser", (_label, search) => {
        const url = new URL(reviews.generate(undefined, search), "http://x.test");
        const query = parseTableViewQuery(url.searchParams);
        expect(url.pathname).toBe("/products/reviews");
        expect(query.filter).toEqual("filter" in search ? search.filter : []);
        expect(query.filterOr).toEqual("filterOr" in search ? search.filterOr : []);
        expect(query.sort).toEqual("sort" in search ? search.sort : []);
        expect(query.page).toBe("page" in search ? search.page : 1);
    });

    it("writes extras after the grammar and sheets last", () => {
        const products = defineListRoute("/products");
        expect(products.generate(undefined, { extras: { category: 12, q: undefined } })).toBe("/products?category=12");
        expect(defineListRoute("/coupons").generate(undefined, { extras: { q: "OFF 10" } })).toBe("/coupons?q=OFF+10");
        expect(
            products.generate(undefined, {
                filter: [scopeFilter("brand_id", 2)],
                extras: { status: "trash" },
                sheets: [{ sheet: "taxonomy.detail", entity: "brand:2" }],
            }),
        ).toBe("/products?filter%5B%5D=brand_id%3Ain%3A2&status=trash&sheets=taxonomy.detail~brand:2");
        expect(products.generate()).toBe("/products");
    });
});

describe("match", () => {
    const detail = defineRoute("/orders/:id/invoice");

    it("returns the decoded params of its own page and null otherwise", () => {
        expect(detail.match("/orders/12/invoice")).toEqual({ id: "12" });
        expect(detail.match("/orders/a%2Fb/invoice")).toEqual({ id: "a/b" });
        expect(detail.match("/orders/12/invoice/")).toEqual({ id: "12" });
        expect(detail.match("/orders/12/invoice?x=1#y")).toEqual({ id: "12" });
        expect(detail.match("/orders/12")).toBeNull();
        expect(detail.match("/orders//invoice")).toBeNull();
        expect(detail.match("/orders/%E0%A4%A/invoice")).toBeNull();
        expect(defineRoute("/").match("/")).toEqual({});
    });

    it("round-trips generate → match for awkward values", () => {
        for (const id of ["12", "a b", "a/b", "?#&", "گوشی‌ها", "100%"]) {
            expect(detail.match(detail.generate({ id }))).toEqual({ id });
        }
    });

    it("matches a page or what is under it, on whole segments", () => {
        const products = defineRoute("/products");
        expect(products.matches("/products")).toBe(true);
        expect(products.matches("/products/reviews")).toBe(false);
        expect(products.matches("/products/reviews", "startsWith")).toBe(true);
        expect(products.matches("/products-x", "startsWith")).toBe(false);
        expect(defineRoute("/").matches("/orders", "startsWith")).toBe(false);
    });

    it("reads the params of a page from any path below it", () => {
        const tenant = defineRoute("/tenants/:id");
        expect(tenant.matchPrefix("/tenants/3")).toEqual({ id: "3" });
        expect(tenant.matchPrefix("/tenants/3/edit?x=1")).toEqual({ id: "3" });
        expect(tenant.matchPrefix("/tenants")).toBeNull();
        expect(tenant.matchPrefix("/plans/3")).toBeNull();
        expect(defineRoute("/").matchPrefix("/tenants")).toBeNull();
    });

    it("spells its app directory", () => {
        expect(detail.directory).toBe("/orders/[id]/invoice");
        expect(defineRoute("/").directory).toBe("/");
    });
});

describe("tables", () => {
    const table = {
        home: defineRoute("/"),
        products: {
            list: defineListRoute("/products"),
            create: defineRoute("/products/new"),
            detail: defineRoute("/products/:id"),
        },
    } as const;

    it("flattens and finds, literals first", () => {
        expect(flattenRoutes(table).map((route) => route.template)).toEqual(["/", "/products", "/products/new", "/products/:id"]);
        expect(findRoute(table, "/products/new")?.route).toBe(table.products.create);
        expect(findRoute(table, "/products/9")?.params).toEqual({ id: "9" });
        expect(findRoute(table, "/nope/1/2")).toBeNull();
    });
});

describe("external hrefs", () => {
    it("takes absolute URLs and host routes only", () => {
        expect(externalHref("https://shop.example.com/x")).toBe("https://shop.example.com/x");
        expect(externalHref("mailto:a@b.c")).toBe("mailto:a@b.c");
        expect(externalHref("/api/exports/1/download")).toBe("/api/exports/1/download");
        expect(() => externalHref("/orders")).toThrow();
        expect(() => externalHref("//evil.test")).toThrow();
    });

    it("joins a table path onto another app's origin", () => {
        expect(absoluteHref("https://admin.example.com/", "/orders/1")).toBe("https://admin.example.com/orders/1");
        expect(() => absoluteHref("admin.example.com", "/x")).toThrow();
        expect(() => absoluteHref("https://a.test", "//evil.test")).toThrow();
    });
});
