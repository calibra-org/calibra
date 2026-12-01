import { describe, expect, it } from "vitest";

import { linkKey, refKey } from "./model";
import {
    isValidPageSlug,
    nextFreeSlug,
    normalizePageSlug,
    PAGE_ID_PATTERN,
    PAGE_SLUG_MAX,
    pageSlugPath,
    pageSlugProblem,
    RESERVED_PAGE_SLUGS,
} from "./page-slug";
import { parseLinkInput } from "./parse";
import { readLink, resolveHref, stableHref } from "./read";

describe("normalizePageSlug", () => {
    it.each([
        ["About Us", "about-us"],
        ["  Shipping & Returns!  ", "shipping-returns"],
        ["درباره ما", "درباره-ما"],
        ["شرايط و قوانين", "شرایط-و-قوانین"],
        ["كتاب", "کتاب"],
        ["می‌خواهم", "می-خواهم"],
        ["سؤال‌های متداول", "سؤال-های-متداول"],
        ["قوانين ۱۴۰۳", "قوانین-1403"],
        ["سال ٢٠٢٤", "سال-2024"],
        ["مُحَمَّد", "محمد"],
        ["فـــروش", "فروش"],
        ["ＡＢＣ１２", "abc12"],
        ["ﻻﺎ", "لاا"],
        ["a؜b", "a-b"],
        ["a؀b؅c", "a-b-c"],
        ["a‮b⁦c", "a-b-c"],
        ["--a---b--", "a-b"],
        ["خانه/پیوند?x=1", "خانه-پیوند-x-1"],
        ["همهٔ کالاها", "همه-کالاها"],
        ["", ""],
        ["!!!", ""],
    ])("%j → %j", (input, expected) => {
        expect(normalizePageSlug(input)).toBe(expected);
    });

    it("keeps the Persian letters of the explicit class", () => {
        const letters = "ءآأؤإئابةتثجحخدذرزسشصضطظعغفقلمنوهیپچژکگۀ";
        expect(normalizePageSlug(letters)).toBe(letters);
    });

    it("cuts long slugs to 80 characters at a dash when it can", () => {
        const words = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" ");
        const slug = normalizePageSlug(words);
        expect(Array.from(slug).length).toBeLessThanOrEqual(PAGE_SLUG_MAX);
        expect(slug.endsWith("-")).toBe(false);
        expect(words.replace(/ /g, "-").startsWith(slug)).toBe(true);
        expect(normalizePageSlug("x".repeat(200))).toBe("x".repeat(80));
    });

    it("is idempotent", () => {
        for (const raw of ["درباره ما", "About Us", "قوانين ۱۴۰۳", "a؜b"]) {
            const once = normalizePageSlug(raw);
            expect(normalizePageSlug(once)).toBe(once);
        }
    });
});

describe("isValidPageSlug", () => {
    it.each(["about", "درباره-ما", "faq-2", "a", "x".repeat(80), "قوانین-1403"])("%s is valid", (slug) => {
        expect(isValidPageSlug(slug)).toBe(true);
    });

    it.each([
        ["", "invalid"],
        ["About", "invalid"],
        ["about-", "invalid"],
        ["a--b", "invalid"],
        ["123", "invalid"],
        ["1-2-3", "invalid"],
        ["x".repeat(81), "invalid"],
        ["شرايط", "invalid"],
        ["a؜b", "invalid"],
        ["a b", "invalid"],
        ["new", "reserved"],
        ["index", "reserved"],
        ["__shell__", "invalid"],
    ])("%j is refused (%s)", (slug, reason) => {
        expect(isValidPageSlug(slug)).toBe(false);
        expect(pageSlugProblem(slug)).toBe(reason);
    });

    it("lists only slugs a normalized slug can actually be", () => {
        for (const slug of RESERVED_PAGE_SLUGS) expect(normalizePageSlug(slug)).toBe(slug);
    });
});

describe("nextFreeSlug", () => {
    it("returns the base when it is free", () => {
        expect(nextFreeSlug("about", new Set())).toBe("about");
    });

    it("appends -2, -3, … when taken", () => {
        expect(nextFreeSlug("about", new Set(["about"]))).toBe("about-2");
        expect(nextFreeSlug("about", new Set(["about", "about-2", "about-3"]))).toBe("about-4");
        expect(nextFreeSlug("درباره", (slug) => slug === "درباره")).toBe("درباره-2");
    });

    it("stays within 80 characters with a 79-character base", () => {
        const base = `${"a".repeat(40)}-${"b".repeat(38)}`;
        expect(base.length).toBe(79);
        const next = nextFreeSlug(base, new Set([base]));
        expect(next.length).toBeLessThanOrEqual(PAGE_SLUG_MAX);
        expect(next.endsWith("-2")).toBe(true);
        expect(isValidPageSlug(next)).toBe(true);
        const long = "c".repeat(80);
        const cut = nextFreeSlug(long, new Set([long]));
        expect(cut).toBe(`${"c".repeat(78)}-2`);
    });

    it("never returns a reserved slug", () => {
        expect(nextFreeSlug("new", new Set())).toBe("new-2");
    });
});

describe("pageSlugPath + PAGE_ID_PATTERN", () => {
    it("encodes each slug once", () => {
        expect(pageSlugPath("about")).toBe("/pages/about");
        expect(pageSlugPath("درباره-ما")).toBe(`/pages/${encodeURIComponent("درباره-ما")}`);
        expect(pageSlugPath("درباره-ما")).not.toContain("%25");
    });

    it.each([
        ["1", true],
        ["123456789012345678", true],
        ["0", false],
        ["01", false],
        ["1234567890123456789", false],
        ["۱۲۳", false],
        ["12a", false],
    ])("%s → %s", (raw, ok) => {
        expect(PAGE_ID_PATTERN.test(raw)).toBe(ok);
    });
});

describe("the shop_page link kind", () => {
    const entities = {
        "shop_page:5": { slug: "درباره-ما", label: "درباره ما", published: true },
        "shop_page:6": { slug: "draft", label: "Draft", published: false },
    };

    it("reads, keys and references by id", () => {
        const link = readLink({ kind: "shop_page", id: "5" });
        expect(link).toEqual({ v: 1, kind: "shop_page", id: 5 });
        expect(linkKey(link!)).toBe(refKey("shop_page", 5));
        expect(readLink({ kind: "shop_page", id: 0 })).toBeNull();
        expect(readLink({ kind: "shop_page", slug: "about" })).toBeNull();
    });

    it("resolves a Persian slug encoded exactly once, on every template", () => {
        for (const template of ["bazaar", "default"]) {
            const href = resolveHref({ kind: "shop_page", id: 5 }, { template, entities });
            expect(href).toBe(`/pages/${encodeURIComponent("درباره-ما")}`);
            expect(href).toMatch(/^\/pages\/%D8%AF/);
            expect(href).not.toContain("%25");
        }
    });

    it("hides a page that is not live, or missing", () => {
        expect(resolveHref({ kind: "shop_page", id: 6 }, { template: "bazaar", entities })).toBeNull();
        expect(resolveHref({ kind: "shop_page", id: 7 }, { template: "bazaar", entities })).toBeNull();
    });

    it("has a stable id route", () => {
        expect(stableHref({ kind: "shop_page", id: 5 })).toBe("/pages/5");
    });

    it("round-trips a resolved href through the paste parser", () => {
        const href = resolveHref({ kind: "shop_page", id: 5 }, { template: "bazaar", entities })!;
        expect(parseLinkInput(href)).toMatchObject({ type: "lookup", lookup: "shop_page", slug: "درباره-ما" });
        expect(parseLinkInput(`/en${href}`)).toMatchObject({ type: "lookup", lookup: "shop_page", slug: "درباره-ما" });
        expect(parseLinkInput("/pages/12")).toMatchObject({ type: "link", link: { kind: "shop_page", id: 12 } });
        expect(parseLinkInput("/pages/About-Us")).toMatchObject({ type: "lookup", lookup: "shop_page", slug: "about-us" });
        expect(parseLinkInput("/pages/a/b")).toMatchObject({ type: "link", link: { kind: "path" } });
        expect(parseLinkInput("/pages/!!!")).toMatchObject({ type: "link", link: { kind: "path" } });
    });
});
