import { describe, expect, it } from "vitest";

import type { AdminCollection } from "#/lib/queries/marketing";

import {
    COLLECTION_SLUG,
    collectionBody,
    collectionItemCount,
    collectionToForm,
    EMPTY_COLLECTION_FORM,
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
        { locale: "en", title: "Summer picks", description: null },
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
    it("reads both titles, the thumbnail and resolves item labels, keeping #id for unknown ones", () => {
        const values = collectionToForm(COLLECTION, new Map([[11, { name: "کفش", imageUrl: null }]]));
        expect(values.titleFa).toBe("منتخب تابستان");
        expect(values.titleEn).toBe("Summer picks");
        expect(values.descriptionEn).toBe("");
        expect(values.image).toEqual({ id: 3, url: "https://cdn/x-t.webp" });
        expect(values.items.map((item) => item.label)).toEqual(["کفش", "#12"]);
        expect(values.rules.sort).toBe("newest");
        expect(values.rules.limit).toBe(24);
    });
});

describe("collectionBody", () => {
    it("drops the English row without an English title and nulls empty descriptions", () => {
        const body = collectionBody({ ...EMPTY_COLLECTION_FORM, titleFa: "  نو ", slug: "new" });
        expect(body.translations).toEqual([{ locale: "fa", title: "نو", description: null }]);
        expect(body.product_ids).toEqual([]);
        expect(body.image_media_id).toBeNull();
    });

    it("keeps the hand-picked order", () => {
        const values = collectionToForm(COLLECTION, new Map());
        const body = collectionBody({ ...values, items: [values.items[1]!, values.items[0]!] });
        expect(body.product_ids).toEqual([12, 11]);
    });
});

describe("sameCollectionBody", () => {
    it("ignores labels and thumbnails, but not order", () => {
        const a = collectionToForm(COLLECTION, new Map());
        const b = collectionToForm(COLLECTION, new Map([[11, { name: "کفش", imageUrl: "https://cdn/k.webp" }]]));
        expect(sameCollectionBody(a, b)).toBe(true);
        expect(sameCollectionBody(a, { ...a, items: [...a.items].reverse() })).toBe(false);
    });
});

describe("slugs", () => {
    it("suggests a slug from the English title and validates it", () => {
        expect(slugifyCollection("  Summer Picks 2026! ")).toBe("summer-picks-2026");
        expect(COLLECTION_SLUG.test("summer-picks")).toBe(true);
        expect(COLLECTION_SLUG.test("Summer")).toBe(false);
        expect(COLLECTION_SLUG.test("a--b")).toBe(false);
    });
});

describe("collectionItemCount", () => {
    it("counts hand-picked items live and the saved count for a rule", () => {
        const values = collectionToForm(COLLECTION, new Map());
        expect(collectionItemCount(values, COLLECTION)).toBe(2);
        expect(collectionItemCount({ ...values, type: "rule" }, { ...COLLECTION, product_count: 40 })).toBe(40);
    });
});
