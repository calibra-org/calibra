import { describe, expect, it } from "vitest";

import {
    addImages,
    imageIssues,
    makeCover,
    moveImage,
    moveToFront,
    nudgeImage,
    removeImages,
    replaceImage,
    restoreImages,
    summarizeGallery,
    toggleSelection,
    versionsByImage,
} from "./images-model";

const IDS = [10, 20, 30, 40, 50];

describe("gallery order", () => {
    it("moves an image forwards and backwards, shifting the ones between", () => {
        expect(moveImage(IDS, 0, 3)).toEqual([20, 30, 40, 10, 50]);
        expect(moveImage(IDS, 4, 1)).toEqual([10, 50, 20, 30, 40]);
        expect(moveImage(IDS, 2, 2)).toEqual(IDS);
        expect(moveImage(IDS, 2, 9)).toEqual(IDS);
    });

    it("nudges one step and stops at the ends", () => {
        expect(nudgeImage(IDS, 30, -1)).toEqual([10, 30, 20, 40, 50]);
        expect(nudgeImage(IDS, 30, 1)).toEqual([10, 20, 40, 30, 50]);
        expect(nudgeImage(IDS, 10, -1)).toEqual(IDS);
        expect(nudgeImage(IDS, 50, 1)).toEqual(IDS);
        expect(nudgeImage(IDS, 99, 1)).toEqual(IDS);
    });

    it("makes an image the cover and keeps the others in order", () => {
        expect(makeCover(IDS, 40)).toEqual([40, 10, 20, 30, 50]);
        expect(makeCover(IDS, 10)).toEqual(IDS);
        expect(makeCover(IDS, 99)).toEqual(IDS);
    });

    it("moves a selection to the front in its current order", () => {
        expect(moveToFront(IDS, new Set([50, 20]))).toEqual([20, 50, 10, 30, 40]);
    });

    it("removes images and appends new ones without duplicates", () => {
        expect(removeImages(IDS, new Set([10, 40]))).toEqual([20, 30, 50]);
        expect(addImages([10, 20], [20, 30, 30, Number.NaN, 40])).toEqual([10, 20, 30, 40]);
    });

    it("replaces in place, dropping the replacement's other copy", () => {
        expect(replaceImage(IDS, 10, 99)).toEqual([99, 20, 30, 40, 50]);
        expect(replaceImage(IDS, 20, 40)).toEqual([10, 40, 30, 50]);
        expect(replaceImage(IDS, 77, 99)).toEqual(IDS);
        expect(replaceImage(IDS, 20, 20)).toEqual(IDS);
    });

    it("undo puts removed images back where they were, keeping later additions", () => {
        const snapshot = [...IDS];
        const removed = removeImages(IDS, new Set([20, 40]));
        expect(restoreImages(addImages(removed, [60]), snapshot)).toEqual([10, 20, 30, 40, 50, 60]);
    });

    it("never mutates its input", () => {
        const ids = [...IDS];
        moveImage(ids, 0, 4);
        makeCover(ids, 50);
        replaceImage(ids, 10, 20);
        expect(ids).toEqual(IDS);
    });
});

describe("imageIssues", () => {
    it("flags a missing alt, a low resolution and a non-square photo", () => {
        expect(imageIssues({ alt: " ", width: 600, height: 900 })).toEqual(["missingAlt", "lowRes", "notSquare"]);
        expect(imageIssues({ alt: "کفش", width: 1200, height: 1200 })).toEqual([]);
        expect(imageIssues({ alt: "کفش", width: 1200, height: 1220 })).toEqual([]);
    });

    it("raises no size warnings while the dimensions are unknown", () => {
        expect(imageIssues({ alt: null, width: null, height: null })).toEqual(["missingAlt"]);
        expect(imageIssues(undefined)).toEqual([]);
    });
});

describe("summarizeGallery", () => {
    it("counts each issue and points at the first image that has it", () => {
        const facts: Record<number, { alt: string | null; width: number; height: number }> = {
            10: { alt: "a", width: 1500, height: 1500 },
            20: { alt: null, width: 500, height: 500 },
            30: { alt: null, width: 1600, height: 900 },
        };
        const summary = summarizeGallery([10, 20, 30, 40], (id) => facts[id]);
        expect(summary.count).toBe(4);
        expect(summary.issues).toEqual({
            missingAlt: { count: 2, firstId: 20 },
            lowRes: { count: 1, firstId: 20 },
            notSquare: { count: 1, firstId: 30 },
        });
    });
});

describe("versionsByImage", () => {
    it("groups versions by the photo they show, in version order", () => {
        const map = versionsByImage([
            { key: "a", imageMediaId: 10 },
            { key: "b", imageMediaId: null },
            { key: "c", imageMediaId: 10 },
            { key: "d", imageMediaId: 20 },
        ]);
        expect(map.get(10)?.map((version) => version.key)).toEqual(["a", "c"]);
        expect(map.get(20)?.map((version) => version.key)).toEqual(["d"]);
        expect(map.has(30)).toBe(false);
    });
});

describe("toggleSelection", () => {
    it("toggles one image, and Shift selects the range from the anchor", () => {
        expect([...toggleSelection(IDS, new Set(), 20, null, false)]).toEqual([20]);
        expect([...toggleSelection(IDS, new Set([20]), 20, 20, false)]).toEqual([]);
        expect([...toggleSelection(IDS, new Set([20]), 40, 20, true)].sort()).toEqual([20, 30, 40]);
        expect([...toggleSelection(IDS, new Set(), 10, 40, true)].sort()).toEqual([10, 20, 30, 40]);
    });
});
