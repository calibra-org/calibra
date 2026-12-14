import { describe, expect, it } from "vitest";

import type { PostDocument } from "./model";
import { samplePostDocument } from "./sample";
import { countWords, cutAtWord, postExcerpt, postPlainText, postReadingMinutes, postWordCount } from "./text";

function docOf(...texts: string[]): PostDocument {
    return { type: "doc", content: texts.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) };
}

describe("countWords (the admin countText cases)", () => {
    it("counts Persian words joined by a zero-width non-joiner as one word", () => {
        expect(countWords("این گوشی‌ها خوب است")).toBe(4);
        expect(countWords("می‌شود")).toBe(1);
    });

    it("is zero for an empty or blank text", () => {
        expect(countWords(" \n ")).toBe(0);
        expect(countWords("")).toBe(0);
    });
});

describe("postPlainText + postWordCount", () => {
    it("reads one line per text block, hard breaks as newlines, atoms skipped", () => {
        const doc: PostDocument = {
            type: "doc",
            content: [
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "تیتر" }] },
                {
                    type: "paragraph",
                    content: [
                        { type: "text", text: "a" },
                        { type: "hardBreak" },
                        { type: "text", text: "b", marks: [{ type: "bold" }] },
                    ],
                },
                { type: "image", attrs: { media_id: 1, alt: "not text", size: "full", align: "center" } },
                { type: "paragraph" },
                {
                    type: "bulletList",
                    content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "item" }] }] }],
                },
                { type: "codeBlock", content: [{ type: "text", text: "x = 1" }] },
            ],
        };
        expect(postPlainText(doc)).toBe("تیتر\na\nb\nitem\nx = 1");
        expect(postWordCount(doc)).toBe(7);
    });

    it("counts the sample document", () => {
        expect(postWordCount(samplePostDocument())).toBeGreaterThan(10);
        expect(postPlainText(null)).toBe("");
    });
});

describe("postReadingMinutes", () => {
    it.each([
        [0, "fa", 1],
        [1, "fa", 1],
        [200, "fa", 1],
        [201, "fa", 2],
        [1000, "fa", 5],
        [230, "en", 1],
        [231, "en", 2],
        [400, "de", 2],
        [-5, "fa", 1],
    ])("%i words in %s → %i min", (words, locale, minutes) => {
        expect(postReadingMinutes(words, locale)).toBe(minutes);
    });
});

describe("postExcerpt", () => {
    it("takes the first paragraph with text", () => {
        const doc: PostDocument = {
            type: "doc",
            content: [
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
                { type: "paragraph" },
                {
                    type: "paragraph",
                    content: [{ type: "text", text: "  First   words " }, { type: "hardBreak" }, { type: "text", text: "line" }],
                },
                { type: "paragraph", content: [{ type: "text", text: "Second" }] },
            ],
        };
        expect(postExcerpt(doc)).toBe("First words line");
    });

    it("cuts at a word boundary with an ellipsis, within max", () => {
        const long = "واژه ".repeat(60).trim();
        const excerpt = postExcerpt(docOf(long));
        expect(Array.from(excerpt).length).toBeLessThanOrEqual(160);
        expect(excerpt.endsWith("واژه…")).toBe(true);
        expect(postExcerpt(docOf("short text"), 160)).toBe("short text");
        expect(postExcerpt(docOf(), 160)).toBe("");
    });

    it.each([
        ["hello world foo", 11, "hello…"],
        ["hello world foo", 12, "hello world…"],
        ["abcdefghij", 5, "abcd…"],
        ["abc", 3, "abc"],
    ])("cutAtWord(%j, %i) → %j", (text, max, expected) => {
        expect(cutAtWord(text, max)).toBe(expected);
    });
});
