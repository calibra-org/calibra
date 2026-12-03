import { describe, expect, it } from "vitest";

import type { AdminMedia } from "#/lib/types";

import {
    acceptedType,
    acceptsFile,
    acceptsMedia,
    acceptTypeOptions,
    addUploaded,
    allSelected,
    fileInputAccept,
    hasSelection,
    missingIds,
    rememberRows,
    removeFromSelection,
    selectionFromValue,
    selectionOrder,
    selectionToRows,
    toggleAll,
    toggleSelection,
} from "./selection-model";

function mockRow(id: number, overrides: Partial<AdminMedia> = {}): AdminMedia {
    return {
        id,
        kind: "image",
        url: `https://example.com/${id}.jpg`,
        filename: `${id}.jpg`,
        title: null,
        alt: null,
        caption: null,
        description: null,
        mime: "image/jpeg",
        width: null,
        height: null,
        variants: null,
        sizeBytes: null,
        uploadedByUserId: null,
        createdAt: null,
        updatedAt: null,
        ...overrides,
    };
}

describe("toggleSelection — single mode", () => {
    it("replaces an empty selection with the tapped id", () => {
        expect(toggleSelection([], 7, "single")).toEqual([7]);
    });

    it("clears the selection when the same id is tapped again", () => {
        expect(toggleSelection([7], 7, "single")).toEqual([]);
    });

    it("swaps to the tapped id when a different id was selected", () => {
        expect(toggleSelection([7], 9, "single")).toEqual([9]);
    });

    it("only honours the first selected id, never accumulating", () => {
        expect(toggleSelection([3], 4, "single")).toEqual([4]);
    });
});

describe("toggleSelection — multiple mode", () => {
    it("adds an id to an empty selection", () => {
        expect(toggleSelection([], 1, "multiple")).toEqual([1]);
    });

    it("appends new ids to preserve selection order", () => {
        expect(toggleSelection([1, 2], 3, "multiple")).toEqual([1, 2, 3]);
    });

    it("removes an id that was already selected", () => {
        expect(toggleSelection([1, 2, 3], 2, "multiple")).toEqual([1, 3]);
    });

    it("is a no-op when removing the only selected id is requested twice", () => {
        const once = toggleSelection([5], 5, "multiple");
        expect(once).toEqual([]);
        expect(toggleSelection(once, 5, "multiple")).toEqual([5]);
    });
});

describe("hasSelection", () => {
    it("is false on an empty selection", () => {
        expect(hasSelection([])).toBe(false);
    });

    it("is true once one id is present", () => {
        expect(hasSelection([42])).toBe(true);
    });
});

describe("selectionFromValue", () => {
    it("returns an empty array for null/undefined", () => {
        expect(selectionFromValue(null)).toEqual([]);
        expect(selectionFromValue(undefined)).toEqual([]);
    });

    it("wraps a single id in an array", () => {
        expect(selectionFromValue(11)).toEqual([11]);
    });

    it("clones array inputs so callers don't mutate the source", () => {
        const source = [1, 2];
        const out = selectionFromValue(source);
        expect(out).toEqual([1, 2]);
        out.push(3);
        expect(source).toEqual([1, 2]);
    });
});

describe("selectionToRows", () => {
    it("returns rows in the selection order, not the pool order", () => {
        const pool = [mockRow(1), mockRow(2), mockRow(3)];
        const out = selectionToRows([3, 1], pool);
        expect(out.map((r) => r.id)).toEqual([3, 1]);
    });

    it("silently drops ids that the pool doesn't carry", () => {
        const pool = [mockRow(1), mockRow(2)];
        const out = selectionToRows([1, 99, 2], pool);
        expect(out.map((r) => r.id)).toEqual([1, 2]);
    });

    it("returns an empty array on an empty selection", () => {
        expect(selectionToRows([], [mockRow(1)])).toEqual([]);
    });
});

describe("selection order", () => {
    it("numbers the tiles in the order they were chosen, not the grid order", () => {
        let selection: number[] = [];
        for (const id of [30, 10, 20]) selection = toggleSelection(selection, id, "multiple");
        expect([...selectionOrder(selection)]).toEqual([
            [30, 1],
            [10, 2],
            [20, 3],
        ]);
    });

    it("closes the gap when a middle item is removed", () => {
        const order = selectionOrder(removeFromSelection([30, 10, 20], 10));
        expect(order.get(30)).toBe(1);
        expect(order.get(20)).toBe(2);
        expect(order.has(10)).toBe(false);
    });
});

describe("selection across folders, filters and searches", () => {
    /** Two scopes' pages: the folder «بنرها» (ids 1–3) and a search for «کفش» (ids 7–9). */
    const banners = [mockRow(1), mockRow(2), mockRow(3)];
    const shoes = [mockRow(7), mockRow(8), mockRow(9)];

    it("keeps a choice made in one scope after the grid shows another", () => {
        let selection = toggleSelection([], 2, "multiple");
        let known = rememberRows(new Map(), [banners[1] as AdminMedia]);
        /** The grid now shows the search; the banner is not on it. */
        selection = toggleSelection(selection, 8, "multiple");
        known = rememberRows(known, [shoes[1] as AdminMedia]);
        expect(selection).toEqual([2, 8]);
        expect(selectionToRows(selection, [...known.values()]).map((row) => row.id)).toEqual([2, 8]);
    });

    it("select all on a page adds only that page, after what was chosen elsewhere", () => {
        const fromBanners = toggleSelection([], 3, "multiple");
        const all = toggleAll(
            fromBanners,
            shoes.map((row) => row.id),
            "multiple",
        );
        expect(all).toEqual([3, 7, 8, 9]);
        expect(allSelected(all, [7, 8, 9])).toBe(true);
    });

    it("select all again clears that page only", () => {
        expect(toggleAll([3, 7, 8, 9], [7, 8, 9], "multiple")).toEqual([3]);
    });

    it("select all keeps the existing order of tiles already chosen on the page", () => {
        expect(toggleAll([8, 3], [7, 8, 9], "multiple")).toEqual([8, 3, 7, 9]);
    });

    it("select all does nothing in single mode or on an empty page", () => {
        expect(toggleAll([4], [7, 8], "single")).toEqual([4]);
        expect(toggleAll([4], [], "multiple")).toEqual([4]);
        expect(allSelected([4], [])).toBe(false);
    });

    it("lists the preselected ids it has no row for, so they are fetched by id", () => {
        const known = rememberRows(new Map(), banners);
        expect(missingIds([2, 40, 3, 41], known)).toEqual([40, 41]);
    });

    it("remembers the newest copy of a row", () => {
        const known = rememberRows(rememberRows(new Map(), [mockRow(1, { alt: null })]), [mockRow(1, { alt: "کفش" })]);
        expect(known.get(1)?.alt).toBe("کفش");
        expect(known.size).toBe(1);
    });
});

describe("uploads inside the picker", () => {
    it("replace the choice in single mode", () => {
        expect(addUploaded([5], 12, "single")).toEqual([12]);
    });

    it("join the end of the choice in multi mode, once", () => {
        expect(addUploaded([5], 12, "multiple")).toEqual([5, 12]);
        expect(addUploaded([5, 12], 12, "multiple")).toEqual([5, 12]);
    });
});

describe("type constraints", () => {
    const photo = mockRow(1, { mime: "image/webp" });
    const manual = mockRow(2, { mime: "application/pdf" });

    it("takes any file by default", () => {
        expect(acceptsMedia("any", manual)).toBe(true);
        expect(acceptsFile("any", { type: "application/zip" })).toBe(true);
        expect(acceptTypeOptions("any")).toContain("all");
    });

    it("an images-only consumer refuses other files, held or dropped", () => {
        expect(acceptsMedia("image", photo)).toBe(true);
        expect(acceptsMedia("image", manual)).toBe(false);
        expect(acceptsFile("image", { type: "image/png" })).toBe(true);
        expect(acceptsFile("image", { type: "application/pdf" })).toBe(false);
        expect(acceptsFile("image", { type: "" })).toBe(false);
    });

    it("locks the type filter and the file chooser to the consumer's kind", () => {
        expect(acceptTypeOptions("image")).toEqual(["image"]);
        expect(acceptedType("image", "video")).toBe("image");
        expect(acceptedType("any", "video")).toBe("video");
        expect(fileInputAccept("image")).toBe("image/*");
        expect(fileInputAccept("any")).toBeUndefined();
        expect(fileInputAccept("document")).toBeUndefined();
    });
});
