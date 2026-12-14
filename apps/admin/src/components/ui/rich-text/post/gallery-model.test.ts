import { POST_MAX_GALLERY_ITEMS, POST_TEXT_CAPS } from "@raayti/composer/post";
import { describe, expect, it } from "vitest";

import {
    type GalleryItem,
    galleryMissingAlt,
    galleryProblem,
    galleryReducer,
    parseGalleryItemsData,
    readGalleryColumns,
    readGalleryItems,
    readGalleryLayout,
    storedGalleryItems,
} from "./gallery-model";

const item = (id: number, alt = `alt ${id}`, caption = ""): GalleryItem => ({ media_id: id, alt, caption });
const ids = (items: readonly GalleryItem[]) => items.map((entry) => entry.media_id);

describe("reading gallery attributes", () => {
    it("keeps valid items once each, cuts texts and caps the list", () => {
        expect(
            readGalleryItems([
                { media_id: 3, alt: "a", caption: "c" },
                { media_id: 3, alt: "again" },
                { media_id: 0 },
                { media_id: "4" },
                null,
                { media_id: 5, alt: "x".repeat(POST_TEXT_CAPS.alt + 9), caption: 7 },
            ]),
        ).toEqual([
            { media_id: 3, alt: "a", caption: "c" },
            { media_id: 5, alt: "x".repeat(POST_TEXT_CAPS.alt), caption: "" },
        ]);
        const many = Array.from({ length: POST_MAX_GALLERY_ITEMS + 3 }, (_, index) => ({ media_id: index + 1 }));
        expect(readGalleryItems(many)).toHaveLength(POST_MAX_GALLERY_ITEMS);
        expect(readGalleryItems("nope")).toEqual([]);
    });

    it("keeps alt text and captions on one line, as the server requires", () => {
        expect(readGalleryItems([{ media_id: 1, alt: "a\nb", caption: "line one \r\n\n line two" }])).toEqual([
            item(1, "a b", "line one line two"),
        ]);
        expect(galleryReducer([item(1)], { type: "update", mediaId: 1, patch: { caption: "x\ny" } })[0]?.caption).toBe("x y");
        expect(galleryReducer([], { type: "add", media: [{ id: 2, caption: "library\ncaption" }] })[0]?.caption).toBe(
            "library caption",
        );
    });

    it("falls back to the defaults for layout and columns", () => {
        expect(readGalleryLayout("carousel")).toBe("carousel");
        expect(readGalleryLayout("masonry")).toBe("grid");
        expect(readGalleryColumns(2)).toBe(2);
        expect(readGalleryColumns("2")).toBe(2);
        expect(readGalleryColumns(4)).toBe(3);
        expect(readGalleryColumns(undefined)).toBe(3);
    });

    it("reads a copied element's items", () => {
        expect(parseGalleryItemsData('[{"media_id":1,"alt":"a"}]')).toEqual([item(1, "a")]);
        expect(parseGalleryItemsData("{broken")).toEqual([]);
        expect(parseGalleryItemsData(null)).toEqual([]);
    });
});

describe("galleryReducer", () => {
    const start = [item(1), item(2), item(3)];

    it("adds picks in order, skipping ones it has, seeded from the library's alt and caption", () => {
        const next = galleryReducer(start, {
            type: "add",
            media: [
                { id: 2, alt: "dup" },
                { id: 9, alt: "nine", caption: "cap" },
                { id: 8, alt: null },
            ],
        });
        expect(next).toEqual([...start, item(9, "nine", "cap"), item(8, "")]);
    });

    it("stops adding at the cap and returns the same list when nothing is added", () => {
        const full = Array.from({ length: POST_MAX_GALLERY_ITEMS }, (_, index) => item(index + 1));
        expect(galleryReducer(full, { type: "add", media: [{ id: 999 }] })).toBe(full);
        expect(galleryReducer(start, { type: "add", media: [{ id: 1 }, { id: -4 }] })).toBe(start);
        const almost = full.slice(1);
        expect(ids(galleryReducer(almost, { type: "add", media: [{ id: 500 }, { id: 501 }] })).at(-1)).toBe(500);
    });

    it("reorders by the dropped id list and never loses an item", () => {
        expect(ids(galleryReducer(start, { type: "reorder", ids: [3, 1, 2] }))).toEqual([3, 1, 2]);
        expect(ids(galleryReducer(start, { type: "reorder", ids: [2, 77] }))).toEqual([2, 1, 3]);
        expect(galleryReducer(start, { type: "reorder", ids: [1, 2, 3] })).toBe(start);
    });

    it("removes one picture", () => {
        expect(ids(galleryReducer(start, { type: "remove", mediaId: 2 }))).toEqual([1, 3]);
        expect(galleryReducer(start, { type: "remove", mediaId: 42 })).toBe(start);
    });

    it("updates alt and caption, cut to their caps", () => {
        const next = galleryReducer(start, { type: "update", mediaId: 1, patch: { caption: "c".repeat(400) } });
        expect(next[0]).toEqual({ media_id: 1, alt: "alt 1", caption: "c".repeat(POST_TEXT_CAPS.caption) });
        expect(next[1]).toBe(start[1]);
        expect(galleryReducer(start, { type: "update", mediaId: 1, patch: { alt: "alt 1" } })).toBe(start);
    });
});

describe("gallery checks", () => {
    it("needs two pictures to be saved", () => {
        expect(galleryProblem([item(1)])).toBe("tooFew");
        expect(galleryProblem([item(1), item(2)])).toBeNull();
    });

    it("counts pictures without alt text", () => {
        expect(galleryMissingAlt([item(1, " "), item(2), item(3, "")])).toBe(2);
    });

    it("stores a caption only when there is one", () => {
        expect(storedGalleryItems([item(1), item(2, "b", "cap")])).toEqual([
            { media_id: 1, alt: "alt 1" },
            { media_id: 2, alt: "b", caption: "cap" },
        ]);
    });
});
