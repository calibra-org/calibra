import { describe, expect, it } from "vitest";

import { PAGE_SLUG_MAX } from "./page-slug";
import {
    BLOG_SEGMENT,
    isValidPostSlug,
    nextFreePostSlug,
    normalizePostSlug,
    POST_ID_PATTERN,
    POST_SLUG_MAX,
    postSlugPath,
    postSlugProblem,
    RESERVED_POST_SLUGS,
} from "./post-slug";

describe("normalizePostSlug", () => {
    it.each([
        ["Hello World", "hello-world"],
        ["راهنمای خرید گوشي", "راهنمای-خرید-گوشی"],
        ["۱۰ نکته برای عکاسی", "10-نکته-برای-عکاسی"],
        ["می‌خواهم بدانم", "می-خواهم-بدانم"],
        ["", ""],
    ])("%j → %j", (input, expected) => {
        expect(normalizePostSlug(input)).toBe(expected);
    });

    it("is idempotent", () => {
        for (const raw of ["راهنمای خرید", "Hello World!", "قوانين ۱۴۰۳"]) {
            const once = normalizePostSlug(raw);
            expect(normalizePostSlug(once)).toBe(once);
        }
    });
});

describe("postSlugProblem", () => {
    it.each(["hello", "راهنمای-خرید", "page-2", "tags", "feed-news", "x".repeat(POST_SLUG_MAX)])("%s is valid", (slug) => {
        expect(postSlugProblem(slug)).toBeNull();
        expect(isValidPostSlug(slug)).toBe(true);
    });

    it.each(["page", "category", "tag", "author", "feed", "new", "index", "preview"])("%s is reserved", (slug) => {
        expect(postSlugProblem(slug)).toBe("reserved");
        expect(isValidPostSlug(slug)).toBe(false);
    });

    it.each(["", "Hello", "123", "a--b", "x".repeat(POST_SLUG_MAX + 1), "feed.xml", "_preview", "شرايط"])(
        "%j is invalid",
        (slug) => {
            expect(postSlugProblem(slug)).toBe("invalid");
        },
    );

    it("keeps the page-slug length cap", () => {
        expect(POST_SLUG_MAX).toBe(PAGE_SLUG_MAX);
    });

    it("reserves every blog route segment", () => {
        for (const segment of ["page", "category", "tag", "feed", "feed.xml", "_preview"]) {
            expect(RESERVED_POST_SLUGS).toContain(segment);
        }
    });
});

describe("nextFreePostSlug", () => {
    it("returns the base when it is free", () => {
        expect(nextFreePostSlug("hello", new Set())).toBe("hello");
    });

    it("suffixes a taken slug", () => {
        expect(nextFreePostSlug("hello", new Set(["hello", "hello-2"]))).toBe("hello-3");
        expect(nextFreePostSlug("راهنما", (slug) => slug === "راهنما")).toBe("راهنما-2");
    });

    it.each(["page", "category", "tag", "feed", "author", "new"])("never returns the reserved %s", (slug) => {
        expect(nextFreePostSlug(slug, new Set())).toBe(`${slug}-2`);
    });
});

describe("postSlugPath + POST_ID_PATTERN", () => {
    it("builds the blog path, encoded once", () => {
        expect(BLOG_SEGMENT).toBe("blog");
        expect(postSlugPath("hello")).toBe("/blog/hello");
        expect(postSlugPath("راهنما")).toBe(`/blog/${encodeURIComponent("راهنما")}`);
        expect(postSlugPath("راهنما")).not.toContain("%25");
    });

    it.each([
        ["1", true],
        ["123456789012345678", true],
        ["0", false],
        ["01", false],
        ["۱۲", false],
        ["1234567890123456789", false],
    ])("%s → %s", (raw, ok) => {
        expect(POST_ID_PATTERN.test(raw)).toBe(ok);
    });
});
