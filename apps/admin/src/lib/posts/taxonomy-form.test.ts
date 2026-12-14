import { describe, expect, it } from "vitest";

import { ProxyError } from "#/lib/queries/api-client";
import type { AdminPostCategory, AdminPostTag } from "#/lib/queries/post-taxonomy";

import {
    parentCandidates,
    postCategoryCreateBody,
    postCategoryUpdateBody,
    postCategoryValues,
    postTagUpdateBody,
    postTagValues,
    takenTagId,
} from "./taxonomy-form";

const category = (partial: Partial<AdminPostCategory> = {}): AdminPostCategory => ({
    id: 4,
    parent_id: null,
    position: 0,
    depth: 0,
    slug: "news",
    url_path: "/blog/category/news",
    old_slugs: [],
    name: { fa: "اخبار", en: "News" },
    description: { fa: "تازه‌ها", en: null },
    seo: { fa: { title: null, description: null }, en: { title: null, description: null } },
    cover_media_id: null,
    cover_url: null,
    noindex: false,
    post_count: 2,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    ...partial,
});

describe("post category form", () => {
    it("creates in the editing language, with the parent and no address unless one was typed", () => {
        const values = { ...postCategoryValues(null, 7), name: { fa: " راهنما ", en: "" }, slug: "" };
        expect(postCategoryCreateBody(values, "fa")).toEqual({
            name: { fa: "راهنما" },
            slug: null,
            parent_id: 7,
            description: { fa: null },
            seo: { fa: { title: null, description: null } },
            cover_media_id: null,
            noindex: false,
        });
        expect(postCategoryCreateBody({ ...values, slug: "راهنمای خرید" }, "fa").slug).toBe("راهنمای-خرید");
    });

    it("sends only what changed, in the editing language only", () => {
        const saved = postCategoryValues(category());
        expect(postCategoryUpdateBody(saved, saved, "fa")).toEqual({});
        const next = {
            ...saved,
            description: { fa: "", en: "" },
            seoTitle: { fa: "اخبار فروشگاه", en: "" },
            cover: { id: 9, url: "/m/9.webp" },
            noindex: true,
        };
        expect(postCategoryUpdateBody(saved, next, "fa")).toEqual({
            description: { fa: null },
            seo: { fa: { title: "اخبار فروشگاه" } },
            cover_media_id: 9,
            noindex: true,
        });
    });

    it("never clears a name or an address", () => {
        const saved = postCategoryValues(category());
        expect(postCategoryUpdateBody(saved, { ...saved, name: { fa: "  ", en: "News" }, slug: "" }, "fa")).toEqual({});
        expect(postCategoryUpdateBody(saved, { ...saved, slug: "Latest News" }, "fa")).toEqual({ slug: "latest-news" });
    });

    it("offers parents whose children stay within the levels", () => {
        const rows = [category({ id: 1, depth: 0 }), category({ id: 2, depth: 1 }), category({ id: 3, depth: 2 })];
        expect(parentCandidates(rows, 3).map((row) => row.id)).toEqual([1, 2]);
    });
});

describe("post tag form", () => {
    const tag: AdminPostTag = {
        id: 3,
        slug: "camera",
        url_path: "/blog/tag/camera",
        name: { fa: "دوربین" },
        post_count: 1,
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
    };

    it("sends the changed name and address", () => {
        const saved = postTagValues(tag);
        expect(postTagUpdateBody(saved, saved, "fa")).toEqual({});
        expect(postTagUpdateBody(saved, { name: { fa: "عکاسی" }, slug: "photo" }, "fa")).toEqual({
            name: { fa: "عکاسی" },
            slug: "photo",
        });
    });

    it("reads the tag a taken name belongs to", () => {
        const taken = new ProxyError("failed", 422, {
            errors: [{ rule: "E_POST_TAG_NAME_TAKEN", field: "name.fa", message: "…", meta: { tag_id: 12 } }],
        });
        expect(takenTagId(taken)).toBe(12);
        expect(takenTagId(new ProxyError("failed", 422, { errors: [{ rule: "E_POST_TAG_SLUG_TAKEN" }] }))).toBeNull();
        expect(takenTagId(new Error("network"))).toBeNull();
    });
});
