import { describe, expect, it } from "vitest";

import { mediaPatch, stepForKey } from "./sheet-model";

const ROW = { alt: "کفش", title: null, caption: "", description: "قدیمی" };

describe("stepForKey", () => {
    it("steps with J / K, the vertical arrows and the reading-direction arrows", () => {
        expect(stepForKey("j", true)).toBe(1);
        expect(stepForKey("k", false)).toBe(-1);
        expect(stepForKey("ArrowLeft", true)).toBe(1);
        expect(stepForKey("ArrowRight", true)).toBe(-1);
        expect(stepForKey("ArrowLeft", false)).toBe(-1);
        expect(stepForKey("Enter", true)).toBeNull();
    });
});

describe("mediaPatch", () => {
    it("sends only the changed fields, and an emptied field as null", () => {
        expect(mediaPatch(ROW, { alt: "کفش", title: "", caption: "", description: "قدیمی" })).toEqual({});
        expect(mediaPatch(ROW, { alt: "کفش مشکی", title: "عنوان", caption: "", description: "  " })).toEqual({
            alt: "کفش مشکی",
            title: "عنوان",
            description: null,
        });
    });
});
