import { describe, expect, it } from "vitest";

import { looksLikeLink, parseLinkInput } from "./parse";
import { coerceLink, readLink } from "./read";

function linkOf(raw: string, shopHosts?: string[]) {
    const parsed = parseLinkInput(raw, { shopHosts });
    return parsed.type === "invalid" ? null : parsed.link;
}

describe("parseLinkInput", () => {
    it.each([
        ["/category/253", { kind: "category", id: 253 }],
        ["/en/category/253", { kind: "category", id: 253 }],
        ["/product/12", { kind: "product", id: 12 }],
        ["/products?brand=7", { kind: "brand", id: 7 }],
        ["/products?brand=7&sort=newest", { kind: "brand", id: 7 }],
        ["/products?tag=3", { kind: "tag", id: 3 }],
        ["/products?category=9", { kind: "category", id: 9 }],
        ["/deals", { kind: "deals" }],
        ["/products?on_sale=1", { kind: "deals" }],
        ["/", { kind: "page", key: "home" }],
        ["/products", { kind: "page", key: "products" }],
        ["/brands", { kind: "page", key: "brands" }],
        ["/account/orders", { kind: "page", key: "orders" }],
        ["/search?q=گوشی", { kind: "search", query: "گوشی" }],
        ["/about", { kind: "path", href: "/about" }],
        ["/products?min=100&brand=2", { kind: "path", href: "/products?min=100&brand=2" }],
    ])("%s", (raw, expected) => {
        expect(linkOf(raw)).toMatchObject(expected);
    });

    it("asks for a lookup on slug paths and keeps a working path meanwhile", () => {
        const parsed = parseLinkInput("/category/گوشی-موبایل");
        expect(parsed).toMatchObject({ type: "lookup", lookup: "category", slug: "گوشی-موبایل", link: { kind: "path" } });
        expect(parseLinkInput("/collections/summer")).toMatchObject({ type: "lookup", lookup: "collection", slug: "summer" });
        expect(parseLinkInput("/products?brand=apple")).toMatchObject({ type: "lookup", lookup: "brand", slug: "apple" });
    });

    it("turns this shop's own URLs into shop links", () => {
        expect(linkOf("https://aurora.example.ir/en/category/5?utm=x", ["Aurora.example.ir"])).toMatchObject({
            kind: "category",
            id: 5,
        });
        expect(linkOf("https://aurora.example.ir/category/5", ["aurora.example.ir"])).toMatchObject({ kind: "category", id: 5 });
        expect(linkOf("https://aurora.example.ir:443/deals", ["aurora.example.ir"])).toMatchObject({ kind: "deals" });
    });

    it("keeps other sites as external links and flags plain http", () => {
        expect(parseLinkInput("https://example.com/a")).toMatchObject({
            type: "link",
            external: true,
            insecure: false,
            link: { kind: "url", href: "https://example.com/a" },
        });
        expect(parseLinkInput("http://example.com")).toMatchObject({ insecure: true });
        expect(parseLinkInput("example.com/x")).toMatchObject({ link: { kind: "url", href: "https://example.com/x" } });
    });

    it.each([
        "javascript:alert(1)",
        "JaVaScRiPt:alert(1)",
        "data:text/html,<script>",
        "//evil.com",
        "/\\evil.com",
        "https://user:pass@example.com",
        "/a b",
        "/a\u202Eb",
        "",
        "vbscript:x",
        "ftp://example.com",
    ])("refuses %j", (raw) => {
        expect(parseLinkInput(raw).type).toBe("invalid");
    });

    it("tells addresses from search words", () => {
        expect(looksLikeLink("/deals")).toBe(true);
        expect(looksLikeLink("https://x.ir")).toBe(true);
        expect(looksLikeLink("digikala.com")).toBe(true);
        expect(looksLikeLink("گوشی سامسونگ")).toBe(false);
        expect(looksLikeLink("samsung")).toBe(false);
    });
});

describe("readLink", () => {
    it("canonicalizes and drops unknown keys", () => {
        expect(readLink({ kind: "category", id: "12", extra: 1 })).toEqual({ v: 1, kind: "category", id: 12 });
        expect(readLink({ kind: "page", key: "cart" })).toEqual({ v: 1, kind: "page", key: "cart" });
        expect(readLink({ kind: "search", query: "  a   b ", filters: { brand: 3, on_sale: true, junk: 1 } })).toEqual({
            v: 1,
            kind: "search",
            query: "a b",
            filters: { brand: 3, on_sale: true },
        });
        expect(readLink({ kind: "deals", label: { fa: " تخفیف ها ", en: "" } })).toEqual({
            v: 1,
            kind: "deals",
            label: { fa: "تخفیف ها" },
        });
    });

    it.each([
        { kind: "category", id: -1 },
        { kind: "category", id: 1.5 },
        { kind: "nope", id: 1 },
        { kind: "page", key: "admin" },
        { kind: "url", href: "javascript:alert(1)" },
        { kind: "url", href: "/local" },
        { kind: "path", href: "https://x.ir" },
        { kind: "path", href: "//evil.com" },
        { kind: "search", query: "" },
        { kind: "search", query: "x", filters: { sort: "random" } },
        { kind: "deals", label: { fa: "<b>x</b>" } },
        { kind: "deals", v: 2 },
        { kind: "constructor" },
        "string",
        null,
    ])("refuses %j", (raw) => {
        expect(readLink(raw)).toBeNull();
    });
});

describe("coerceLink", () => {
    it("reads legacy strings and structured values", () => {
        expect(coerceLink("/category/253")).toEqual({ ok: true, link: { v: 1, kind: "category", id: 253 } });
        expect(coerceLink("")).toEqual({ ok: true, link: null });
        expect(coerceLink(null)).toEqual({ ok: true, link: null });
        expect(coerceLink({ kind: "deals" })).toEqual({ ok: true, link: { v: 1, kind: "deals" } });
        expect(coerceLink("javascript:alert(1)")).toEqual({ ok: false });
        expect(coerceLink(42)).toEqual({ ok: false });
    });
});
