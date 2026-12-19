import type { PostDocument } from "@raayti/composer/post";
import { describe, expect, it } from "vitest";

import { publishWarnings, readinessInput } from "./publish-warnings";

const para = (text: string) => ({ type: "paragraph" as const, content: [{ type: "text" as const, text }] });
const heading = (level: 2 | 3 | 4) => ({
    type: "heading" as const,
    attrs: { level },
    content: [{ type: "text" as const, text: "h" }],
});
const image = (alt: string) => ({
    type: "image" as const,
    attrs: { media_id: 1, alt, size: "full" as const, align: "center" as const },
});

const LONG = "این یک متن بلند برای خلاصهٔ خودکار است که از هشتاد نویسه بیشتر می‌شود تا هشدار خلاصهٔ کوتاه نیاید.";

const complete = {
    document: { type: "doc", content: [heading(2), para(LONG), image("کفش")] } as PostDocument,
    coverMediaId: 5,
    excerpt: "",
    categoryIds: [1],
    seoDescription: "توضیح",
};

describe("readinessInput", () => {
    it("reads the form as typed, in the given language", () => {
        const document = complete.document;
        const input = readinessInput(
            {
                cover: { id: 9 },
                excerpt: { fa: " خلاصه ", en: "Summary" },
                seoDescription: { fa: "", en: "EN" },
                categoryIds: [3, 4],
            },
            document,
            "fa",
        );
        expect(input).toEqual({ document, coverMediaId: 9, excerpt: " خلاصه ", categoryIds: [3, 4], seoDescription: "" });
        expect(readinessInput({ seoDescription: { fa: "", en: "EN" } }, document, "en").seoDescription).toBe("EN");
    });

    it("treats missing fields as empty", () => {
        expect(readinessInput({}, complete.document, "fa")).toMatchObject({ coverMediaId: null, excerpt: "", categoryIds: [] });
    });

    it("feeds publishWarnings the same items the dialog lists", () => {
        const warnings = publishWarnings(readinessInput({ cover: null, categoryIds: [] }, complete.document, "fa"));
        expect(warnings.map((warning) => warning.code)).toEqual(["noCover", "noCategory", "noSeoDescription"]);
    });
});
