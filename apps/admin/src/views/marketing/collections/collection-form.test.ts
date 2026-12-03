import { describe, expect, it } from "vitest";

import type { AdminCollection } from "#/lib/queries/marketing";

import {
    COLLECTION_SLUG,
    collectionBody,
    collectionItemCount,
    collectionTitle,
    collectionToForm,
    emptyCollectionForm,
    sameCollectionBody,
    slugifyCollection,
} from "./collection-form";

const COLLECTION: AdminCollection = {
    id: 7,
    slug: "summer-picks",
    type: "manual",
    title: "منتخب تابستان",
    description: null,
    translations: [
        { locale: "fa", title: "منتخب تابستان", description: "توضیح" },
        { locale: "en", title: "Summer picks", description: "Hot picks" },
    ],
    image: { id: 3, url: "https://cdn/x.webp", thumbnail_url: "https://cdn/x-t.webp", medium_url: null },
    is_public: true,
    show_on_home: false,
    position: 0,
    rules: { sort: "newest" },
    product_ids: [11, 12],
    product_count: 2,
} as AdminCollection;

describe("collectionToForm", () => {
    it("keeps every stored language, the thumbnail and resolves item labels, keeping #id for unknown ones", () => {
        const values = collectionToForm(COLLECTION, new Map([[11, { name: "کفش", imageUrl: null }]]));
        expect(values.title).toEqual({ fa: "منتخب تابستان", en: "Summer picks" });
        expect(values.description).toEqual({ fa: "توضیح", en: "Hot picks" });
        expect(values.image).toEqual({ id: 3, url: "https://cdn/x-t.webp" });
        expect(values.items.map((item) => item.label)).toEqual(["کفش", "#12"]);
        expect(values.rules.sort).toBe("newest");
        expect(values.rules.limit).toBe(24);
    });
});

describe("collectionBody", () => {
    it("sends only the editing language and nulls an empty description", () => {
        const body = collectionBody({ ...emptyCollectionForm("fa"), title: { fa: "  نو " }, slug: "new" }, "fa");
        expect(body.translations).toEqual([{ locale: "fa", title: "نو", description: null }]);
        expect(body.product_ids).toEqual([]);
        expect(body.image_media_id).toBeNull();
    });

    it("leaves the stored English untouched: a main-language save never sends it", () => {
        const values = collectionToForm(COLLECTION, new Map());
        const body = collectionBody({ ...values, title: { ...values.title, fa: "منتخب پاییز" } }, "fa");
        expect(body.translations).toEqual([{ locale: "fa", title: "منتخب پاییز", description: "توضیح" }]);
        expect(body.translations?.some((row) => row.locale === "en")).toBe(false);
    });

    it("keeps the hand-picked order", () => {
        const values = collectionToForm(COLLECTION, new Map());
        const body = collectionBody({ ...values, items: [values.items[1]!, values.items[0]!] }, "fa");
        expect(body.product_ids).toEqual([12, 11]);
    });
});

describe("sameCollectionBody", () => {
    it("ignores labels and thumbnails, but not order", () => {
        const a = collectionToForm(COLLECTION, new Map());
        const b = collectionToForm(COLLECTION, new Map([[11, { name: "کفش", imageUrl: "https://cdn/k.webp" }]]));
        expect(sameCollectionBody(a, b, "fa")).toBe(true);
        expect(sameCollectionBody(a, { ...a, items: [...a.items].reverse() }, "fa")).toBe(false);
    });
});

describe("slugs", () => {
    it("suggests a slug from a Latin title, nothing from a Persian one, and validates it", () => {
        expect(slugifyCollection("  Summer Picks 2026! ")).toBe("summer-picks-2026");
        expect(slugifyCollection("منتخب تابستان")).toBe("");
        expect(COLLECTION_SLUG.test("summer-picks")).toBe(true);
        expect(COLLECTION_SLUG.test("Summer")).toBe(false);
        expect(COLLECTION_SLUG.test("a--b")).toBe(false);
    });
});

describe("collectionTitle", () => {
    it("shows the main language whatever the API resolved", () => {
        expect(collectionTitle({ ...COLLECTION, title: "Summer picks" }, "fa")).toBe("منتخب تابستان");
    });
});

describe("collectionItemCount", () => {
    it("counts hand-picked items live and the saved count for a rule", () => {
        const values = collectionToForm(COLLECTION, new Map());
        expect(collectionItemCount(values, COLLECTION)).toBe(2);
        expect(collectionItemCount({ ...values, type: "rule" }, { ...COLLECTION, product_count: 40 })).toBe(40);
    });
});
