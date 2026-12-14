import { describe, expect, it } from "vitest";

import { seoDescriptionHint, seoTitleHint, shopHost, snippetTitle } from "./seo";

describe("SEO guidance", () => {
    it("warns past 60 title characters, counting letters not UTF-16 units", () => {
        expect(seoTitleHint("a".repeat(60))).toBe("ok");
        expect(seoTitleHint("a".repeat(61))).toBe("long");
        expect(seoTitleHint("😀".repeat(60))).toBe("ok");
    });

    it("warns on a description under 70 or over 160, and never on an empty one", () => {
        expect(seoDescriptionHint("")).toBe("ok");
        expect(seoDescriptionHint("a".repeat(69))).toBe("short");
        expect(seoDescriptionHint("a".repeat(70))).toBe("ok");
        expect(seoDescriptionHint("a".repeat(160))).toBe("ok");
        expect(seoDescriptionHint("a".repeat(161))).toBe("long");
    });
});

describe("search snippet", () => {
    it("titles like the storefront: the SEO title as is, else the page title and the shop name", () => {
        expect(snippetTitle("  Our story  ", "About", "Volta")).toBe("Our story");
        expect(snippetTitle("", "درباره ما", "ولتا")).toBe("درباره ما | ولتا");
        expect(snippetTitle("", "About", null)).toBe("About");
        expect(snippetTitle("", "  ", "Volta")).toBe("");
    });

    it("collapses the spaces inside a title", () => {
        expect(snippetTitle("  عنوان   سئو ", "نوشته", "ولتا")).toBe("عنوان سئو");
        expect(snippetTitle("", "راهنمای   خرید", "ولتا")).toBe("راهنمای خرید | ولتا");
    });

    it("shows the store's host on the address line", () => {
        expect(shopHost("https://volta.example.com")).toBe("volta.example.com");
        expect(shopHost("http://localhost:13001/")).toBe("localhost:13001");
        expect(shopHost(null)).toBe("");
        expect(shopHost("not a url")).toBe("");
    });
});
