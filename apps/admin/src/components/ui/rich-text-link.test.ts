import { describe, expect, it } from "vitest";

import { linkDisplayText, normalizeLinkHref } from "./rich-text-link";

describe("normalizeLinkHref", () => {
    it.each(["", "   "])("treats %j as removing the link", (raw) => {
        expect(normalizeLinkHref(raw)).toEqual({ kind: "remove" });
    });

    it.each([
        ["https://example.com/a?b=1", "https://example.com/a?b=1"],
        ["  http://example.com  ", "http://example.com"],
        ["HTTPS://EXAMPLE.COM", "HTTPS://EXAMPLE.COM"],
        ["mailto:shop@example.com", "mailto:shop@example.com"],
        ["tel:+982112345678", "tel:+982112345678"],
        ["/collections/summer", "/collections/summer"],
    ])("keeps allowed href %j", (raw, href) => {
        expect(normalizeLinkHref(raw)).toEqual({ kind: "set", href });
    });

    it.each([
        ["example.com", "https://example.com"],
        ["shop.example.ir/p/1?x=2#top", "https://shop.example.ir/p/1?x=2#top"],
    ])("prefixes https:// onto bare host %j", (raw, href) => {
        expect(normalizeLinkHref(raw)).toEqual({ kind: "set", href });
    });

    it.each([
        "javascript:alert(1)",
        "ftp://example.com",
        "//evil.example.com",
        "not a url",
        "https://exa mple.com",
        "localhost",
        "data:text/html,hi",
        "example.c",
    ])("rejects %j", (raw) => {
        expect(normalizeLinkHref(raw)).toEqual({ kind: "invalid" });
    });
});

describe("linkDisplayText", () => {
    it.each([
        ["https://example.com/a", "https://example.com/a"],
        ["/collections/summer", "/collections/summer"],
        ["mailto:shop@example.com", "shop@example.com"],
        ["TEL:+982112345678", "+982112345678"],
    ])("shows %j as %j", (href, text) => {
        expect(linkDisplayText(href)).toBe(text);
    });
});
