import { describe, expect, it } from "vitest";

import type { LinkValue } from "./model";
import { resolveHref, stableHref } from "./read";
import type { LinkEntities } from "./registry";

const entities: LinkEntities = {
    "category:12": { slug: "گوشی-موبایل", label: "گوشی موبایل", published: true },
    "product:7": { slug: "galaxy-s25", label: "Galaxy S25", published: true },
    "product:8": { slug: "draft", label: "Draft", published: false },
    "brand:3": { slug: "samsung", label: "Samsung", published: true },
    "tag:4": { slug: "new", label: "New", published: true },
    "collection:2": { slug: "summer", label: "Summer", published: true },
};

const at = (template: string) => ({ template, entities });

describe("resolveHref", () => {
    it.each<[LinkValue, string, string | null]>([
        [{ kind: "category", id: 12 }, "bazaar", `/category/${encodeURIComponent("گوشی-موبایل")}`],
        [{ kind: "product", id: 7 }, "bazaar", "/product/galaxy-s25"],
        [{ kind: "brand", id: 3 }, "default", "/products?brand=samsung"],
        [{ kind: "tag", id: 4 }, "bazaar", "/products?tag=new"],
        [{ kind: "collection", id: 2 }, "bazaar", "/collections/summer"],
        [{ kind: "deals" }, "bazaar", "/deals"],
        [{ kind: "deals" }, "default", "/products?on_sale=1"],
        [{ kind: "deals" }, "unknown-template", "/products?on_sale=1"],
        [{ kind: "page", key: "brands" }, "bazaar", "/brands"],
        [{ kind: "page", key: "brands" }, "default", "/products"],
        [{ kind: "page", key: "home" }, "bazaar", "/"],
        [{ kind: "search", query: "گوشی" }, "bazaar", `/search?q=${encodeURIComponent("گوشی")}`],
        [{ kind: "search", query: "", filters: { brand: 3, on_sale: true } }, "bazaar", "/products?brand=samsung&on_sale=1"],
        [{ kind: "url", href: "https://example.com/" }, "bazaar", "https://example.com/"],
        [{ kind: "path", href: "/about" }, "bazaar", "/about"],
    ])("%j on %s", (link, template, expected) => {
        expect(resolveHref(link, at(template))).toBe(expected);
    });

    it("hides missing and unpublished targets", () => {
        expect(resolveHref({ kind: "category", id: 99 }, at("bazaar"))).toBeNull();
        expect(resolveHref({ kind: "product", id: 8 }, at("bazaar"))).toBeNull();
        expect(resolveHref(null, at("bazaar"))).toBeNull();
    });

    it("never resolves an unsafe stored href", () => {
        expect(resolveHref({ kind: "url", href: "javascript:alert(1)" }, at("bazaar"))).toBeNull();
        expect(resolveHref({ kind: "path", href: "//evil.com" }, at("bazaar"))).toBeNull();
    });

    it("drops a search filter whose target is gone", () => {
        expect(resolveHref({ kind: "search", query: "x", filters: { brand: 99 } }, at("bazaar"))).toBe("/search?q=x");
    });
});

describe("stableHref", () => {
    it("builds id routes that need no lookup", () => {
        expect(stableHref({ kind: "category", id: 12 })).toBe("/category/12");
        expect(stableHref({ kind: "product", id: 7 })).toBe("/product/7");
        expect(stableHref({ kind: "brand", id: 3 })).toBe("/products?brand=3");
        expect(stableHref({ kind: "collection", id: 2 })).toBeNull();
        expect(stableHref({ kind: "collection", id: 2 }, entities["collection:2"])).toBe("/collections/summer");
        expect(stableHref({ kind: "page", key: "cart" })).toBe("/cart");
    });
});
