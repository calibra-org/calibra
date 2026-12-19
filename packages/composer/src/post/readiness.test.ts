import { describe, expect, it } from "vitest";

import type { PostDocument } from "./model";
import {
    headingOrderIssues,
    headingSkips,
    imagesWithoutAlt,
    postHasContent,
    publishBlockers,
    publishWarnings,
    readiness,
    READINESS_CHECKS,
} from "./readiness";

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

describe("headingSkips", () => {
    it("marks each top-level heading that skips a level", () => {
        const doc = { type: "doc", content: [heading(3), para("x"), heading(2), heading(4)] } as PostDocument;
        expect(headingSkips(doc)).toEqual([true, false, true]);
    });
});

describe("publishBlockers", () => {
    it("is empty for a titled post with text", () => {
        expect(publishBlockers({ document: complete.document, title: "عنوان" })).toEqual([]);
    });

    it("stops a post with no title and a body of empty paragraphs", () => {
        const doc = { type: "doc", content: [{ type: "paragraph" }, para("  ")] } as PostDocument;
        expect(publishBlockers({ document: doc, title: " " })).toEqual(["noTitle", "emptyBody"]);
    });

    it("counts a lone image as content", () => {
        expect(postHasContent({ type: "doc", content: [image("")] } as PostDocument)).toBe(true);
    });
});
