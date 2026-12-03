import type { TableSearch } from "@raayti/shared/routes";
import { describe, expect, test } from "vitest";

import { routes } from "#/lib/routes";

import { legacyId, translateLegacyListParams } from "./legacy-params";
import { scopeFilter } from "./list-href";
import { parseTableViewQuery } from "./serialize";

/** What the list's own `useTableView` reads back from a link. */
function readBack(href: string) {
    const url = new URL(href, "http://admin.test");
    return { path: url.pathname, query: parseTableViewQuery(url.searchParams), params: url.searchParams };
}

describe("links into a list (routes.<list>.generate)", () => {
    const cases: ReadonlyArray<readonly [string, TableSearch]> = [
        ["one product's reviews", { filter: [scopeFilter("product_id", 1133)] }],
        ["one customer's orders", { filter: [{ field: "customer_id", op: "eq", value: 7 }] }],
        ["one coupon's orders", { filter: [scopeFilter("coupon_id", 58)] }],
        [
            "a scope plus a facet and a sort",
            {
                filter: [scopeFilter("product_id", 12), { field: "rating", op: "in", value: [4, 5] }],
                sort: [{ field: "created_at", dir: "desc" }],
            },
        ],
        ["a status tab", { filter: [{ field: "status", op: "eq", value: "pending" }] }],
        ["an OR group", { filterOr: [{ field: "status", op: "eq", value: "draft" }] }],
        ["a date range", { filter: [{ field: "created_at", op: "between", value: ["2026-01-01", "2026-02-01"] }] }],
    ];

    test.each(cases)("%s round-trips through the list's parser", (_label, input) => {
        const { path, query } = readBack(routes.products.reviews.generate(undefined, input));
        expect(path).toBe("/products/reviews");
        expect(query.filter).toEqual(input.filter ?? []);
        expect(query.filterOr).toEqual(input.filterOr ?? []);
        expect(query.sort).toEqual(input.sort ?? []);
        expect(query.page).toBe(1);
    });

    test("speaks the grammar, never a bare record param", () => {
        const href = routes.products.reviews.generate(undefined, { filter: [scopeFilter("product_id", 1133)] });
        expect(href).toBe("/products/reviews?filter%5B%5D=product_id%3Ain%3A1133");
        expect(href).not.toMatch(/[?&]product=/);
    });

    test("carries a list's extras next to the grammar, joining arrays and skipping empties", () => {
        const { params, query } = readBack(
            routes.products.list.generate(undefined, { extras: { category: [3, 9], brand: undefined, tag: "", q: "lamp" } }),
        );
        expect(params.get("category")).toBe("3,9");
        expect(params.get("q")).toBe("lamp");
        expect(params.has("brand")).toBe(false);
        expect(params.has("tag")).toBe(false);
        expect(query.filter).toEqual([]);
    });

    test("with nothing to narrow, it is the bare route", () => {
        expect(routes.orders.list.generate()).toBe("/orders");
    });
});

describe("translateLegacyListParams", () => {
    const reviews = { product: legacyId("product_id") };

    test("turns an old ?product= into the grammar and drops the legacy key", async () => {
        const next = await translateLegacyListParams("?product=1133", reviews);
        expect(next).not.toBeNull();
        const params = new URLSearchParams(next!);
        expect(params.has("product")).toBe(false);
        expect(parseTableViewQuery(params).filter).toEqual([{ field: "product_id", op: "in", value: [1133] }]);
    });

    test("returns null when the URL holds no legacy key, so nothing is rewritten", async () => {
        expect(await translateLegacyListParams("?filter%5B%5D=rating%3Ain%3A5", reviews)).toBeNull();
        expect(await translateLegacyListParams("", reviews)).toBeNull();
    });

    test("keeps the other filters and params, replaces a filter on the same field and resets the page", async () => {
        const next = await translateLegacyListParams(
            "?customer_id=7&filter%5B%5D=customer_id%3Aeq%3A3&filter%5B%5D=status%3Aeq%3Apending&page=4&sheets=x",
            { customer_id: legacyId("customer_id") },
        );
        const params = new URLSearchParams(next!);
        expect(params.get("sheets")).toBe("x");
        expect(params.has("customer_id")).toBe(false);
        const query = parseTableViewQuery(params);
        expect(query.page).toBe(1);
        expect(query.filter).toEqual([
            { field: "status", op: "eq", value: "pending" },
            { field: "customer_id", op: "in", value: [7] },
        ]);
    });

    test("drops a value it cannot read instead of passing it on", async () => {
        const next = await translateLegacyListParams("?product=abc", reviews);
        expect(next).toBe("");
    });

    test("waits for an async resolver (a coupon named by its code)", async () => {
        const next = await translateLegacyListParams("?coupon=SUMMER", {
            coupon: async (code) => (code === "SUMMER" ? { field: "coupon_id", op: "in", value: [58] } : null),
        });
        expect(parseTableViewQuery(new URLSearchParams(next!)).filter).toEqual([{ field: "coupon_id", op: "in", value: [58] }]);
    });
});
