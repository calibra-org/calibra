import { describe, expect, it } from "vitest";

import { countText } from "./state";
import { alignFaces, visibleGroups } from "./toolbar";

describe("toolbar overflow", () => {
    it("shows every group on a desktop-wide editor", () => {
        expect([...visibleGroups(900)]).toEqual(["history", "block", "marks", "align", "lists", "blocks", "insert", "clear"]);
    });

    it("folds the rarely used groups first, keeping marks and inserts on a phone", () => {
        expect([...visibleGroups(322)]).toEqual(["marks", "insert"]);
        expect([...visibleGroups(560)]).toEqual(["block", "marks", "lists", "insert"]);
    });

    it("keeps the inserts to the last", () => {
        expect([...visibleGroups(180)]).toEqual(["insert"]);
        expect([...visibleGroups(40)]).toEqual([]);
    });
});

describe("alignment faces", () => {
    it("names logical alignments by the side they move text to", () => {
        const rtl = alignFaces("rtl");
        expect([rtl.start.label, rtl.end.label]).toEqual(["alignRight", "alignLeft"]);
        expect([rtl.start.keys, rtl.end.keys]).toEqual(["Mod+Shift+R", "Mod+Shift+L"]);
        const ltr = alignFaces("ltr");
        expect([ltr.start.label, ltr.end.label]).toEqual(["alignLeft", "alignRight"]);
    });
});

describe("countText", () => {
    it("counts Persian words joined by a zero-width non-joiner as one word", () => {
        expect(countText("این گوشی‌ها خوب است")).toEqual({ words: 4, characters: 19 });
    });

    it("is zero for an empty or blank document", () => {
        expect(countText(" \n ")).toEqual({ words: 0, characters: 0 });
    });
});
