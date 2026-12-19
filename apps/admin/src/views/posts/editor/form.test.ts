import { describe, expect, it } from "vitest";

import { metaFieldOf, type PostMetaValues, postUpdateBody, primaryAmong } from "./form";

const values = (partial: Partial<PostMetaValues> = {}): PostMetaValues => ({
    slug: "rahnama",
    excerpt: { fa: "", en: "" },
    coverAlt: { fa: "", en: "" },
    seoTitle: { fa: "", en: "" },
    seoDescription: { fa: "", en: "" },
    focusKeyword: { fa: "", en: "" },
    cover: null,
    ogImage: null,
    noindex: false,
    commentsEnabled: true,
    authorId: null,
    categoryIds: [],
    primaryCategoryId: null,
    tagIds: [],
    relatedPosts: [],
    ...partial,
});

describe("primaryAmong", () => {
    it("keeps the chosen category while it is still assigned, else falls back to the first", () => {
        expect(primaryAmong([3, 5], 5)).toBe(5);
        expect(primaryAmong([3, 5], 9)).toBe(3);
        expect(primaryAmong([3, 5], null)).toBe(3);
        expect(primaryAmong([], 5)).toBeNull();
    });
});

describe("postUpdateBody taxonomy", () => {
    it("sends nothing when the categories and tags are unchanged", () => {
        const saved = values({ categoryIds: [1, 2], primaryCategoryId: 2, tagIds: [7] });
        expect(postUpdateBody(saved, values({ categoryIds: [1, 2], primaryCategoryId: 2, tagIds: [7] }), "fa")).toEqual({});
    });

    it("sends the new category list with its primary, and the tags on their own", () => {
        const saved = values({ categoryIds: [1], primaryCategoryId: 1 });
        expect(postUpdateBody(saved, values({ categoryIds: [1, 4], primaryCategoryId: 1, tagIds: [9] }), "fa")).toEqual({
            category_ids: [1, 4],
            tag_ids: [9],
        });
        expect(postUpdateBody(saved, values({ categoryIds: [4], primaryCategoryId: 1 }), "fa")).toEqual({
            category_ids: [4],
            primary_category_id: 4,
        });
        expect(postUpdateBody(saved, values({ categoryIds: [], primaryCategoryId: 1 }), "fa")).toEqual({
            category_ids: [],
            primary_category_id: null,
        });
    });

    it("sends only the primary when the order is the same and another category leads", () => {
        const saved = values({ categoryIds: [1, 4], primaryCategoryId: 1 });
        expect(postUpdateBody(saved, values({ categoryIds: [1, 4], primaryCategoryId: 4 }), "fa")).toEqual({
            primary_category_id: 4,
        });
    });

    it("maps the taxonomy field errors onto the form", () => {
        expect(metaFieldOf("category_ids", "fa")).toBe("categoryIds");
        expect(metaFieldOf("primary_category_id", "fa")).toBe("primaryCategoryId");
        expect(metaFieldOf("tag_ids", "fa")).toBe("tagIds");
    });
});

describe("postUpdateBody related posts", () => {
    const related = (id: number) => ({
        id,
        title: { fa: `نوشته ${id}` },
        slug: `post-${id}`,
        cover_url: null,
        display_status: "published" as const,
    });

    it("sends the ids in their new order only when the list or its order changed", () => {
        const saved = values({ relatedPosts: [related(1), related(2)] });
        expect(postUpdateBody(saved, values({ relatedPosts: [related(1), related(2)] }), "fa")).toEqual({});
        expect(postUpdateBody(saved, values({ relatedPosts: [related(2), related(1)] }), "fa")).toEqual({
            related_post_ids: [2, 1],
        });
        expect(postUpdateBody(saved, values({ relatedPosts: [] }), "fa")).toEqual({ related_post_ids: [] });
        expect(metaFieldOf("related_post_ids", "fa")).toBe("relatedPosts");
    });
});
