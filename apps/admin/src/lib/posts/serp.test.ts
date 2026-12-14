import { describe, expect, it } from "vitest";

import {
    buildSerp,
    SERP_DESCRIPTION_MAX,
    SERP_TITLE_MAX,
    serpBreadcrumb,
    serpFullDescription,
    serpFullTitle,
    truncateChars,
} from "./serp";

const base = {
    seoTitle: "",
    title: "راهنمای خرید گوشی",
    shopName: "ولتا",
    seoDescription: "",
    excerpt: "",
    autoExcerpt: "",
    host: "volta.example.com",
    slug: "راهنمای-خرید",
};

describe("truncateChars", () => {
    it.each([
        ["", 5, "", false],
        ["سلام", 4, "سلام", false],
        ["سلام دنیا", 5, "سلام…", true],
        ["abcdef", 4, "abc…", true],
    ])("%j at %i → %j", (text, max, expected, cut) => {
        expect(truncateChars(text, max)).toEqual({ text: expected, cut });
    });

    it("counts code points, so an emoji is one character", () => {
        expect(truncateChars("😀😀😀", 3)).toEqual({ text: "😀😀😀", cut: false });
        expect(truncateChars("😀😀😀😀", 3)).toEqual({ text: "😀😀…", cut: true });
    });

    it("never ends the cut text on a space before the ellipsis", () => {
        expect(truncateChars("ab cd", 4).text).toBe("ab…");
    });
});

describe("serpFullTitle", () => {
    it("prefers the SEO title, spaces collapsed", () => {
        expect(serpFullTitle("  عنوان   سئو ", "نوشته", "ولتا")).toBe("عنوان سئو");
    });

    it("falls back to «title | shop», or the title alone without a shop name", () => {
        expect(serpFullTitle("", "نوشته", "ولتا")).toBe("نوشته | ولتا");
        expect(serpFullTitle("", "نوشته", null)).toBe("نوشته");
        expect(serpFullTitle(" ", " ", "ولتا")).toBe("");
    });
});

describe("serpFullDescription", () => {
    it.each([
        [
            { seoDescription: "متا", excerpt: "خلاصه", autoExcerpt: "خودکار" },
            { text: "متا", source: "seo" },
        ],
        [
            { seoDescription: " ", excerpt: "خلاصه", autoExcerpt: "خودکار" },
            { text: "خلاصه", source: "excerpt" },
        ],
        [
            { seoDescription: "", excerpt: "", autoExcerpt: "خودکار" },
            { text: "خودکار", source: "auto" },
        ],
        [
            { seoDescription: "", excerpt: "", autoExcerpt: "" },
            { text: "", source: "none" },
        ],
    ])("%j", (input, expected) => {
        expect(serpFullDescription(input)).toEqual(expected);
    });
});

describe("serpBreadcrumb", () => {
    it("is host › blog › slug, with the language segment for English", () => {
        expect(serpBreadcrumb("volta.example.com", "راهنما")).toEqual(["volta.example.com", "blog", "راهنما"]);
        expect(serpBreadcrumb("volta.example.com", "guide", "/en")).toEqual(["volta.example.com", "en", "blog", "guide"]);
    });

    it("drops an unknown host and an empty slug", () => {
        expect(serpBreadcrumb("", "")).toEqual(["blog"]);
    });
});

describe("buildSerp", () => {
    it("cuts the title at 60 and the description at 160 characters", () => {
        const serp = buildSerp({ ...base, seoTitle: "ا".repeat(80), seoDescription: "ب".repeat(200) });
        expect(Array.from(serp.title)).toHaveLength(SERP_TITLE_MAX);
        expect(serp.title.endsWith("…")).toBe(true);
        expect(serp.titleCut).toBe(true);
        expect(Array.from(serp.description)).toHaveLength(SERP_DESCRIPTION_MAX);
        expect(serp.descriptionCut).toBe(true);
        expect(serp.descriptionSource).toBe("seo");
    });

    it("keeps what fits and names where the description came from", () => {
        const serp = buildSerp({ ...base, autoExcerpt: "اولین پاراگراف" });
        expect(serp).toEqual({
            title: "راهنمای خرید گوشی | ولتا",
            titleCut: false,
            description: "اولین پاراگراف",
            descriptionCut: false,
            descriptionSource: "auto",
            breadcrumb: ["volta.example.com", "blog", "راهنمای-خرید"],
        });
    });
});
