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

    it("seeds from the page, empty strings for missing values", () => {
        expect(saved).toMatchObject({
            titleFa: "درباره ما",
            titleEn: "About us",
            slug: "about",
            seoFaTitle: "عنوان",
            seoFaDescription: "",
            seoEnDescription: "About",
            ogImage: { id: 9, url: "https://cdn.example/9.webp" },
        });
    });

    it("sends nothing when nothing changed (whitespace included)", () => {
        const body = pageUpdateBody(saved, { ...saved, titleFa: " درباره ما " });
        expect(body).toEqual({});
        expect(hasChanges(body)).toBe(false);
    });

    it("sends only the changed fields, trimmed, with cleared values as null", () => {
        const body = pageUpdateBody(saved, {
            ...saved,
            slug: "our-story",
            seoFaTitle: "  ",
            seoFaDescription: " توضیح ",
            noindex: true,
            ogImage: null,
        });
        expect(body).toEqual({
            slug: "our-story",
            seo: { fa: { title: null, description: "توضیح" } },
            noindex: true,
            og_image_id: null,
        });
    });

    it("removes English with a null title and leaves English SEO out", () => {
        const body = pageUpdateBody(saved, { ...saved, titleEn: "", seoEnTitle: "Ignored" });
        expect(body).toEqual({ title: { en: null } });
    });

    it("sends English SEO while an English title is kept", () => {
        const body = pageUpdateBody(saved, { ...saved, seoEnTitle: "About the shop" });
        expect(body).toEqual({ seo: { en: { title: "About the shop" } } });
    });

    it("sends a new OG image id", () => {
        expect(pageUpdateBody(saved, { ...saved, ogImage: { id: 12, url: "x" } })).toEqual({ og_image_id: 12 });
    });
});
