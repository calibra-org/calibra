import { describe, expect, it } from "vitest";

import { mediaPatch } from "./media-details-modal";

const ROW = { alt: "کفش", title: null, caption: "", description: "قدیمی" };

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
