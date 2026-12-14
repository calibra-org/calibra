import { describe, expect, it } from "vitest";

import { linkKey, refKey } from "./model";
import { PAGE_SLUG_MAX } from "./page-slug";
import { parseLinkInput } from "./parse";
import {
    BLOG_CATEGORY_SEGMENT,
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
import { rankTargets } from "./rank";
import { readLink, resolveHref, stableHref } from "./read";
import { kindsOfGroup } from "./registry";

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

describe("the post link kind", () => {
    const entities = {
        "post:5": { slug: "راهنمای-خرید", label: "راهنمای خرید", published: true },
        "post:6": { slug: "draft", label: "Draft", published: false },
    };

    it("reads, keys and references by id", () => {
        const link = readLink({ kind: "post", id: "5" });
        expect(link).toEqual({ v: 1, kind: "post", id: 5 });
        expect(linkKey(link!)).toBe(refKey("post", 5));
        expect(readLink({ kind: "post", id: 0 })).toBeNull();
        expect(readLink({ kind: "post", slug: "x" })).toBeNull();
    });

    it("is listed under its own picker group", () => {
        expect(kindsOfGroup("posts")).toEqual(["post", "post_category"]);
    });

    it("resolves a Persian slug under /blog, encoded exactly once, on every template", () => {
        for (const template of ["bazaar", "default"]) {
            const href = resolveHref({ kind: "post", id: 5 }, { template, entities });
            expect(href).toBe(`/${BLOG_SEGMENT}/${encodeURIComponent("راهنمای-خرید")}`);
            expect(href).not.toContain("%25");
        }
    });

    it("hides a post that is not live, or missing", () => {
        expect(resolveHref({ kind: "post", id: 6 }, { template: "bazaar", entities })).toBeNull();
        expect(resolveHref({ kind: "post", id: 7 }, { template: "bazaar", entities })).toBeNull();
    });

    it("has a stable id route", () => {
        expect(stableHref({ kind: "post", id: 5 })).toBe("/blog/5");
    });

    it("round-trips a resolved href through the paste parser", () => {
        const href = resolveHref({ kind: "post", id: 5 }, { template: "bazaar", entities })!;
        expect(parseLinkInput(href)).toMatchObject({ type: "lookup", lookup: "post", slug: "راهنمای-خرید" });
        expect(parseLinkInput(`/en${href}`)).toMatchObject({ type: "lookup", lookup: "post", slug: "راهنمای-خرید" });
        expect(parseLinkInput("/blog/12")).toMatchObject({ type: "link", link: { kind: "post", id: 12 } });
        expect(parseLinkInput("/blog/Hello-World")).toMatchObject({ type: "lookup", lookup: "post", slug: "hello-world" });
    });

    it.each(["/blog/page", "/blog/category", "/blog/tag", "/blog/feed.xml", "/blog/_preview", "/blog/Page"])(
        "never reads the blog's own segment %s as a post",
        (path) => {
            const parsed = parseLinkInput(path);
            expect(parsed).not.toMatchObject({ lookup: "post" });
            expect(parsed).not.toMatchObject({ link: { kind: "post" } });
        },
    );

    it("reads /blog as the blog page", () => {
        expect(parseLinkInput("/blog")).toMatchObject({ type: "link", link: { kind: "page", key: "blog" } });
        expect(resolveHref({ kind: "page", key: "blog" }, { template: "default", entities: {} })).toBe("/blog");
    });

    it("ranks a post after a product of the same name", () => {
        const target = (kind: "post" | "product", id: number) => ({
            key: refKey(kind, id),
            kind,
            link: { kind, id },
            label: "هدفون بی‌سیم",
            secondary: null,
            path: null,
            thumbnail: null,
            published: true,
        });
        expect(rankTargets("هدفون", [target("post", 1), target("product", 2)]).map((t) => t.kind)).toEqual(["product", "post"]);
    });
});

describe("the post_category link kind", () => {
    const entities = {
        "post_category:3": { slug: "موبایل", label: "موبایل", published: true },
        "post_category:4": { slug: "gone", label: "Gone", published: false },
    };

    it("reads, keys and references by id", () => {
        const link = readLink({ kind: "post_category", id: "3" });
        expect(link).toEqual({ v: 1, kind: "post_category", id: 3 });
        expect(linkKey(link!)).toBe(refKey("post_category", 3));
        expect(readLink({ kind: "post_category", id: -1 })).toBeNull();
    });

    it("resolves a Persian slug under /blog/category, encoded exactly once, on every template", () => {
        for (const template of ["bazaar", "default"]) {
            const href = resolveHref({ kind: "post_category", id: 3 }, { template, entities });
            expect(href).toBe(`/${BLOG_SEGMENT}/${BLOG_CATEGORY_SEGMENT}/${encodeURIComponent("موبایل")}`);
            expect(href).not.toContain("%25");
        }
    });

    it("hides a category that is unpublished or missing, and has a stable id route", () => {
        expect(resolveHref({ kind: "post_category", id: 4 }, { template: "bazaar", entities })).toBeNull();
        expect(resolveHref({ kind: "post_category", id: 9 }, { template: "bazaar", entities })).toBeNull();
        expect(stableHref({ kind: "post_category", id: 3 })).toBe("/blog/category/3");
    });

    it("round-trips a resolved href through the paste parser", () => {
        const href = resolveHref({ kind: "post_category", id: 3 }, { template: "bazaar", entities })!;
        expect(parseLinkInput(href)).toMatchObject({ type: "lookup", lookup: "post_category", slug: "موبایل" });
        expect(parseLinkInput(`/en${href}`)).toMatchObject({ type: "lookup", lookup: "post_category", slug: "موبایل" });
        expect(parseLinkInput("/blog/category/7")).toMatchObject({ type: "link", link: { kind: "post_category", id: 7 } });
        expect(parseLinkInput("/blog/category/Phones")).toMatchObject({
            type: "lookup",
            lookup: "post_category",
            slug: "phones",
        });
    });

    it.each(["/blog/category", "/blog/category/x/page/2", "/blog/tag/x", "/category/x"])(
        "never reads %s as a blog category",
        (path) => {
            const parsed = parseLinkInput(path);
            expect(parsed).not.toMatchObject({ lookup: "post_category" });
            expect(parsed).not.toMatchObject({ link: { kind: "post_category" } });
        },
    );

    it("ranks a blog category after a shop category and a tag of the same name", () => {
        const target = (kind: "post_category" | "category" | "tag", id: number) => ({
            key: refKey(kind, id),
            kind,
            link: { kind, id },
            label: "موبایل",
            secondary: null,
            path: null,
            thumbnail: null,
            published: true,
        });
        expect(
            rankTargets("موبایل", [target("post_category", 1), target("tag", 2), target("category", 3)]).map((t) => t.kind),
        ).toEqual(["category", "tag", "post_category"]);
    });
});
