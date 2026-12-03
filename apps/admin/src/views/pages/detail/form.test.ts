import { describe, expect, it } from "vitest";

import type { AdminPage } from "#/lib/queries/pages";

import { hasChanges, pageSettingsValues, pageUpdateBody } from "./form";

const page: AdminPage = {
    id: 4,
    slug: "about",
    url_path: "/pages/about",
    title: { fa: "درباره ما", en: "About us" },
    visible: true,
    display_status: "published",
    has_unpublished_changes: false,
    noindex: false,
    template_key: "bazaar",
    preset: "about",
    published_at: "2026-11-30T10:00:00Z",
    scheduled_publish_at: null,
    updated_at: "2026-11-30T10:00:00Z",
    deleted_at: null,
    seo: { fa: { title: "عنوان", description: null }, en: { title: null, description: "About" } },
    og_image: { media_id: 9 },
    og_image_url: "https://cdn.example/9.webp",
    old_slugs: [],
    composable: true,
    limits: { max_pages: 200, used: 3 },
};

describe("page settings form", () => {
    const saved = pageSettingsValues(page);

    it("seeds every stored language, empty strings for missing values", () => {
        expect(saved).toMatchObject({
            title: { fa: "درباره ما", en: "About us" },
            slug: "about",
            seoTitle: { fa: "عنوان", en: "" },
            seoDescription: { fa: "", en: "About" },
            ogImage: { id: 9, url: "https://cdn.example/9.webp" },
        });
    });

    it("sends nothing when nothing changed (whitespace included)", () => {
        const body = pageUpdateBody(saved, { ...saved, title: { ...saved.title, fa: " درباره ما " } }, "fa");
        expect(body).toEqual({});
        expect(hasChanges(body)).toBe(false);
    });

    it("sends only the changed fields, trimmed, with cleared values as null", () => {
        const body = pageUpdateBody(
            saved,
            {
                ...saved,
                slug: "our-story",
                seoTitle: { ...saved.seoTitle, fa: "  " },
                seoDescription: { ...saved.seoDescription, fa: " توضیح " },
                noindex: true,
                ogImage: null,
            },
            "fa",
        );
        expect(body).toEqual({
            slug: "our-story",
            seo: { fa: { title: null, description: "توضیح" } },
            noindex: true,
            og_image_id: null,
        });
    });

    it("never touches the stored English: a main-language save leaves `en` out of the body", () => {
        const body = pageUpdateBody(
            saved,
            {
                ...saved,
                title: { ...saved.title, fa: "داستان ما" },
                seoTitle: { ...saved.seoTitle, fa: "داستان" },
                seoDescription: { ...saved.seoDescription, fa: "توضیح" },
            },
            "fa",
        );
        expect(body).toEqual({
            title: { fa: "داستان ما" },
            seo: { fa: { title: "داستان", description: "توضیح" } },
        });
        expect(body.title).not.toHaveProperty("en");
        expect(body.seo).not.toHaveProperty("en");
    });

    it("even a form whose English was blanked in memory sends no English", () => {
        const body = pageUpdateBody(saved, { ...saved, title: { fa: "درباره ما", en: "" }, seoDescription: {} }, "fa");
        expect(body).toEqual({});
    });

    it("edits another language's text only in that language (the future switcher)", () => {
        const body = pageUpdateBody(saved, { ...saved, seoTitle: { ...saved.seoTitle, en: "About the shop" } }, "en");
        expect(body).toEqual({ seo: { en: { title: "About the shop" } } });
    });

    it("sends a new OG image id", () => {
        expect(pageUpdateBody(saved, { ...saved, ogImage: { id: 12, url: "x" } }, "fa")).toEqual({ og_image_id: 12 });
    });
});
