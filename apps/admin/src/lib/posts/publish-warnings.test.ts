import type { PostDocument } from "@raayti/composer/post";
import { describe, expect, it } from "vitest";

import {
    headingOrderIssues,
    imagesWithoutAlt,
    publishWarnings,
    readiness,
    readinessInput,
    READINESS_CHECKS,
} from "./publish-warnings";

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

describe("publishWarnings", () => {
    it("is empty for a complete post", () => {
        expect(publishWarnings(complete)).toEqual([]);
    });

    it("lists every missing piece in a fixed order", () => {
        const doc = { type: "doc", content: [heading(3), para("کوتاه"), image(""), image(" ")] } as PostDocument;
        expect(publishWarnings({ document: doc, coverMediaId: null, excerpt: "", categoryIds: [], seoDescription: " " })).toEqual(
            [
                { code: "noCover" },
                { code: "shortExcerpt" },
                { code: "imagesWithoutAlt", count: 2 },
                { code: "noCategory" },
                { code: "noSeoDescription" },
                { code: "headingOrder", count: 1 },
            ],
        );
    });

    it("measures the generated excerpt, the first paragraph only", () => {
        const doc = { type: "doc", content: [para("سلام."), para(LONG), para(LONG)] } as PostDocument;
        expect(publishWarnings({ ...complete, document: doc })).toEqual([{ code: "shortExcerpt" }]);
    });

    it("skips the short-excerpt warning when an excerpt is written", () => {
        const doc = { type: "doc", content: [para("کوتاه")] } as PostDocument;
        expect(publishWarnings({ ...complete, document: doc, excerpt: "خلاصه" })).toEqual([]);
    });
});

describe("imagesWithoutAlt", () => {
    it("counts images and gallery pictures without alt text", () => {
        const doc = {
            type: "doc",
            content: [
                image(""),
                {
                    type: "gallery",
                    attrs: {
                        layout: "grid",
                        items: [
                            { media_id: 1, alt: "" },
                            { media_id: 2, alt: "الف" },
                        ],
                    },
                },
            ],
        } as PostDocument;
        expect(imagesWithoutAlt(doc)).toBe(2);
    });
});

describe("headingOrderIssues", () => {
    it.each([
        [[2, 3, 4, 2, 3], 0],
        [[2, 4], 1],
        [[3], 1],
        [[2, 3, 2, 4], 1],
    ] as const)("%j → %i", (levels, expected) => {
        const doc = { type: "doc", content: levels.map((level) => heading(level)) } as PostDocument;
        expect(headingOrderIssues(doc)).toBe(expected);
    });
});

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

describe("readiness", () => {
    it("counts every check as passed for no warnings", () => {
        const result = readiness([]);
        expect(result).toMatchObject({ passed: 6, total: 6 });
        expect(result.checks.map((check) => check.code)).toEqual(READINESS_CHECKS);
    });

    it("maps each warning to its check, in the meter's order", () => {
        const result = readiness([{ code: "imagesWithoutAlt", count: 2 }, { code: "noCover" }]);
        expect(result.passed).toBe(4);
        expect(result.checks.filter((check) => check.warning !== null).map((check) => check.code)).toEqual([
            "noCover",
            "imagesWithoutAlt",
        ]);
        expect(result.checks.find((check) => check.code === "imagesWithoutAlt")?.warning?.count).toBe(2);
    });
});
