import { describe, expect, it } from "vitest";

import { type CollectedRefs, checkField, emptyRefs, type FaqItemsField, type RichTextField } from "./fields";
import { checkRichDoc, type RichDoc, richFromProseMirror, richPlainText, richToProseMirror, tidyRuns } from "./rich";
import { checkRichRun } from "./text";
import type { Issue } from "./types";

const field: RichTextField = { key: "body", kind: "rich_text", label: "x", maxBlocks: 200, maxChars: 20_000 };
const faqField: FaqItemsField = { key: "items", kind: "faq_items", label: "x", max: 40, maxAnswerNewlines: 20 };

function check(raw: unknown, refs: CollectedRefs = emptyRefs()) {
    return checkField(field, raw, ["body"], refs);
}

const codes = (issues: Issue[]) => issues.map((issue) => issue.code);

describe("checkRichRun", () => {
    it("keeps edge spaces and inner spacing untouched", () => {
        expect(checkRichRun("Hello ")).toEqual({ ok: true, value: "Hello ", length: 6 });
        expect(checkRichRun("  two  spaces ")).toMatchObject({ ok: true, value: "  two  spaces " });
        expect(checkRichRun("می‌خواهم")).toMatchObject({ ok: true });
    });

    it.each([
        ["<script>alert(1)</script>", "text_html"],
        ["< img src=x>", "text_html"],
        ["</p>", "text_html"],
        ["<!-- x -->", "text_html"],
        ["＜script＞", "text_html"],
        ["a‮b", "text_control_chars"],
        ["a⁦b", "text_control_chars"],
        ["a\u0000b", "text_control_chars"],
        ["a\u0085b", "text_control_chars"],
        ["line\nbreak", "text_control_chars"],
        ["line\rbreak", "text_control_chars"],
        ["a b", "text_control_chars"],
    ])("refuses %j (%s)", (raw, code) => {
        expect(checkRichRun(raw)).toEqual({ ok: false, code });
    });

    it("allows a lone less-than in prose and strips invisible characters", () => {
        expect(checkRichRun("2 < 3")).toMatchObject({ ok: true, value: "2 < 3" });
        expect(checkRichRun("a﻿b­c")).toMatchObject({ ok: true, value: "abc" });
        expect(checkRichRun("a\tb")).toMatchObject({ ok: true, value: "a b" });
    });
});

describe("the rich_text field kind", () => {
    const doc = (blocks: unknown[]) => ({ v: 1, blocks });

    it("keeps a run's edge spaces: Hello + bold world", () => {
        const result = check({ fa: doc([{ t: "p", runs: [{ text: "Hello " }, { text: "world", marks: ["b"] }] }]) });
        expect(result.errors).toEqual([]);
        const value = result.value as { fa: RichDoc };
        expect(value.fa.blocks[0]).toEqual({ t: "p", runs: [{ text: "Hello " }, { text: "world", marks: ["b"] }] });
        expect(richPlainText(value.fa)).toBe("Hello world");
    });

    it("drops empty runs, merges same-format neighbours, trims only the block edges", () => {
        const result = check({
            fa: doc([
                {
                    t: "p",
                    runs: [{ text: "  a " }, { text: "" }, { text: "b ", marks: ["i", "b"] }, { text: "c  ", marks: ["b", "i"] }],
                },
            ]),
        });
        expect(result.errors).toEqual([]);
        expect((result.value as { fa: RichDoc }).fa.blocks).toEqual([
            { t: "p", runs: [{ text: "a " }, { text: "b c", marks: ["b", "i"] }] },
        ]);
    });

    it("drops empty blocks and an empty locale, and is null when nothing is left", () => {
        expect(
            check({
                fa: doc([
                    { t: "p", runs: [{ text: "   " }] },
                    { t: "h2", text: " " },
                ]),
            }).value,
        ).toBeNull();
        const both = check({ fa: doc([{ t: "h2", text: "عنوان" }]), en: doc([]) });
        expect(both.value).toEqual({ fa: { v: 1, blocks: [{ t: "h2", text: "عنوان" }] } });
        expect(check(null).value).toBeNull();
    });

    it("reads lists, quotes and h3; drops unknown locales", () => {
        const result = check({
            fa: doc([
                { t: "h3", text: "x" },
                { t: "quote", runs: [{ text: "q" }] },
                { t: "ol", items: [[{ text: "one" }], [{ text: " " }], [{ text: "two" }]] },
            ]),
            de: doc([{ t: "p", runs: [{ text: "x" }] }]),
        });
        expect(result.errors).toEqual([]);
        expect(result.value).toEqual({
            fa: {
                v: 1,
                blocks: [
                    { t: "h3", text: "x" },
                    { t: "quote", runs: [{ text: "q" }] },
                    { t: "ol", items: [[{ text: "one" }], [{ text: "two" }]] },
                ],
            },
        });
    });

    it.each([
        [{ fa: "<p>hi</p>" }, "rich_text_invalid"],
        [{ fa: { v: 2, blocks: [] } }, "rich_text_invalid"],
        [{ fa: doc([{ t: "h1", text: "x" }]) }, "rich_text_invalid"],
        [{ fa: doc([{ t: "p", runs: "x" }]) }, "rich_text_invalid"],
        [{ fa: doc([{ t: "p", runs: [{ text: "x", marks: ["u"] }] }]) }, "rich_text_invalid"],
        [{ fa: doc([{ t: "p", runs: [{ text: "<b>x</b>" }] }]) }, "text_html"],
        [{ fa: doc([{ t: "p", runs: [{ text: "a\nb" }] }]) }, "text_control_chars"],
        [{ fa: doc([{ t: "h2", text: "<img src=x onerror=alert(1)>" }]) }, "text_html"],
        [{ fa: doc([{ t: "h2", text: "a\nb" }]) }, "text_control_chars"],
        [{ fa: doc([{ t: "p", runs: [{ text: "x", link: { kind: "url", href: "javascript:alert(1)" } }] }]) }, "link_invalid"],
        [{ fa: doc([{ t: "p", runs: [{ text: "x", link: "" }] }]) }, "link_invalid"],
        ["nope", "rich_text_invalid"],
    ])("refuses %j (%s)", (raw, code) => {
        expect(codes(check(raw).errors)).toContain(code);
    });

    it("reads section dividers: doubles collapse, dividers alone are empty", () => {
        const result = check({
            fa: doc([
                { t: "p", runs: [{ text: "a" }] },
                { t: "hr" },
                { t: "hr", extra: "<b>" },
                { t: "p", runs: [{ text: "b" }] },
            ]),
        });
        expect(result.errors).toEqual([]);
        expect((result.value as { fa: RichDoc }).fa.blocks).toEqual([
            { t: "p", runs: [{ text: "a" }] },
            { t: "hr" },
            { t: "p", runs: [{ text: "b" }] },
        ]);
        expect(check({ fa: doc([{ t: "hr" }, { t: "hr" }]) }).value).toBeNull();
        expect(richPlainText({ v: 1, blocks: [{ t: "p", runs: [{ text: "a" }] }, { t: "hr" }, { t: "h2", text: "b" }] })).toBe(
            "a\nb",
        );
    });

    it("keeps v1 documents written before the divider valid and unchanged", () => {
        const old = doc([
            { t: "h2", text: "x" },
            { t: "p", runs: [{ text: "y", marks: ["b"] }] },
            { t: "ul", items: [[{ text: "z" }]] },
        ]);
        const result = check({ fa: old });
        expect(result.errors).toEqual([]);
        expect(result.value).toEqual({ fa: old });
    });

    it("caps blocks and characters per locale", () => {
        const many = doc(Array.from({ length: 201 }, () => ({ t: "h2", text: "x" })));
        expect(codes(check({ fa: many }).errors)).toContain("rich_text_too_long");
        const long = doc(Array.from({ length: 3 }, () => ({ t: "p", runs: [{ text: "x".repeat(7000) }] })));
        expect(codes(check({ fa: long }).errors)).toContain("rich_text_too_long");
        const fits = doc(Array.from({ length: 2 }, () => ({ t: "p", runs: [{ text: "x".repeat(9000) }] })));
        expect(check({ fa: fits, en: fits }).errors).toEqual([]);
        const list = doc([{ t: "ul", items: Array.from({ length: 101 }, () => [{ text: "x" }]) }]);
        expect(codes(check({ fa: list }).errors)).toContain("rich_text_too_long");
    });

    it("records run links for the tenant check, with their path", () => {
        const refs = emptyRefs();
        const result = check(
            { en: doc([{ t: "p", runs: [{ text: "see " }, { text: "terms", link: { kind: "shop_page", id: 9 } }] }]) },
            refs,
        );
        expect(result.errors).toEqual([]);
        expect(refs.links).toEqual([{ kind: "shop_page", id: 9, path: ["body", "en", "blocks", 0, "runs", 1, "link"] }]);
    });

    it("keeps runs with different links apart", () => {
        expect(
            tidyRuns([
                { text: "a", link: { v: 1, kind: "shop_page", id: 1 } },
                { text: "b", link: { v: 1, kind: "shop_page", id: 2 } },
                { text: "c", link: { v: 1, kind: "shop_page", id: 2 } },
            ]),
        ).toEqual([
            { text: "a", link: { v: 1, kind: "shop_page", id: 1 } },
            { text: "bc", link: { v: 1, kind: "shop_page", id: 2 } },
        ]);
    });

    it("never reads past the structured shape: unknown run keys are dropped", () => {
        const result = check({ fa: doc([{ t: "p", runs: [{ text: "x", html: "<b>", style: "color:red" }] }]) });
        expect(result.errors).toEqual([]);
        expect(JSON.stringify(result.value)).not.toContain("<b>");
        expect(JSON.stringify(result.value)).not.toContain("color");
    });
});

describe("ProseMirror conversion", () => {
    const sample: RichDoc = {
        v: 1,
        blocks: [
            { t: "h2", text: "شرایط" },
            {
                t: "p",
                runs: [
                    { text: "Hello " },
                    { text: "world", marks: ["b"] },
                    { text: " and " },
                    { text: "you", marks: ["b", "i"] },
                ],
            },
            { t: "quote", runs: [{ text: "a quote" }] },
            {
                t: "ul",
                items: [
                    [{ text: "one" }],
                    [
                        { text: "two ", marks: ["i"] },
                        { text: "page", link: { v: 1, kind: "shop_page", id: 4 } },
                    ],
                ],
            },
            { t: "ol", items: [[{ text: "first" }]] },
            { t: "hr" },
            { t: "h3", text: "Sub" },
        ],
    };

    it("round-trips, spaces at run edges included", () => {
        expect(richFromProseMirror(richToProseMirror(sample))).toEqual(sample);
    });

    it("writes StarterKit node and mark names", () => {
        const pm = richToProseMirror(sample);
        expect(pm.content!.map((node) => node.type)).toEqual([
            "heading",
            "paragraph",
            "blockquote",
            "bulletList",
            "orderedList",
            "horizontalRule",
            "heading",
        ]);
        const runs = pm.content![1]!.content!;
        expect(runs[1]).toEqual({ type: "text", text: "world", marks: [{ type: "bold" }] });
        const linkMark = pm.content![3]!.content![1]!.content![0]!.content![1]!.marks![0]!;
        expect(linkMark).toEqual({ type: "link", attrs: { href: "/pages/4", link: { v: 1, kind: "shop_page", id: 4 } } });
        expect(richToProseMirror(null)).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    });

    it("reads editor output leniently", () => {
        const doc = richFromProseMirror({
            type: "doc",
            content: [
                { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Top" }] },
                { type: "heading", attrs: { level: 5 }, content: [{ type: "text", text: "Deep" }] },
                {
                    type: "paragraph",
                    content: [
                        { type: "text", text: "a" },
                        { type: "hardBreak" },
                        { type: "text", text: "b", marks: [{ type: "strong" }, { type: "underline" }] },
                        { type: "text", text: "c", marks: [{ type: "link", attrs: { href: "/category/12" } }] },
                    ],
                },
                { type: "paragraph" },
                { type: "codeBlock", content: [{ type: "text", text: "code" }] },
                {
                    type: "bulletList",
                    content: [
                        {
                            type: "listItem",
                            content: [
                                { type: "paragraph", content: [{ type: "text", text: "outer" }] },
                                {
                                    type: "bulletList",
                                    content: [
                                        {
                                            type: "listItem",
                                            content: [{ type: "paragraph", content: [{ type: "text", text: "inner" }] }],
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        });
        expect(doc.blocks).toEqual([
            { t: "h2", text: "Top" },
            { t: "h3", text: "Deep" },
            {
                t: "p",
                runs: [{ text: "a " }, { text: "b", marks: ["b"] }, { text: "c", link: { v: 1, kind: "category", id: 12 } }],
            },
            { t: "p", runs: [{ text: "code" }] },
            { t: "ul", items: [[{ text: "outer inner" }]] },
        ]);
        expect(richFromProseMirror(null)).toEqual({ v: 1, blocks: [] });
        expect(richFromProseMirror({ type: "doc", content: "x" })).toEqual({ v: 1, blocks: [] });
    });

    it("the validator still refuses markup an editor might smuggle in", () => {
        const doc = richFromProseMirror({
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "<img src=x>" }] }],
        });
        expect(codes(check({ fa: doc }).errors)).toContain("text_html");
    });
});

describe("the faq_items field kind", () => {
    const item = (id: string, q: unknown, a: unknown) => ({ id, q, a });

    it("keeps a 15-line answer", () => {
        const answer = Array.from({ length: 15 }, (_, i) => `line ${i}`).join("\n");
        const result = checkField(faqField, [item("fq_aaaaaa", { fa: "q?" }, { fa: answer })], ["items"], emptyRefs());
        expect(result.errors).toEqual([]);
        expect((result.value as { a: { fa: string } }[])[0]!.a.fa.split("\n")).toHaveLength(15);
    });

    it("allows empty rows while the merchant writes", () => {
        const result = checkField(faqField, [item("fq_aaaaaa", null, null)], ["items"], emptyRefs());
        expect(result.errors).toEqual([]);
        expect(result.value).toEqual([{ id: "fq_aaaaaa", q: { fa: "" }, a: { fa: "" } }]);
    });

    it.each([
        [[item("fq_aaaaaa", { fa: "a\nb" }, { fa: "x" })], "text_control_chars"],
        [[item("fq_aaaaaa", { fa: "q" }, { fa: Array.from({ length: 22 }, () => "x").join("\n") })], "text_control_chars"],
        [[item("fq_aaaaaa", { fa: "<script>" }, { fa: "x" })], "text_html"],
        [[item("fq_aaaaaa", { fa: "q".repeat(201) }, { fa: "x" })], "text_too_long"],
        [[item("fq_aaaaaa", { fa: "q" }, { fa: "a".repeat(2001) })], "text_too_long"],
        [[item("bad", { fa: "q" }, { fa: "a" })], "bad_id"],
        [[item("fq_aaaaaa", { fa: "q" }, { fa: "a" }), item("fq_aaaaaa", { fa: "q" }, { fa: "a" })], "duplicate_id"],
        [["x"], "faq_item_invalid"],
        [
            Array.from({ length: 41 }, (_, i) => item(`fq_${String(i).padStart(6, "0")}`, { fa: "q" }, { fa: "a" })),
            "faq_too_many",
        ],
        ["nope", "setting_invalid"],
    ])("refuses %#", (raw, code) => {
        expect(codes(checkField(faqField, raw, ["items"], emptyRefs()).errors)).toContain(code);
    });
});

describe("rich document limits come from the definition", () => {
    it("a definition may only lower the hard caps", () => {
        const tight: RichTextField = { ...field, maxBlocks: 2, maxChars: 5 };
        expect(
            codes(
                checkField(
                    tight,
                    {
                        fa: {
                            v: 1,
                            blocks: [
                                { t: "h2", text: "a" },
                                { t: "h2", text: "b" },
                                { t: "h2", text: "c" },
                            ],
                        },
                    },
                    [],
                    emptyRefs(),
                ).errors,
            ),
        ).toContain("rich_text_too_long");
        const errors: Issue[] = [];
        checkRichDoc({ v: 1, blocks: [{ t: "h2", text: "abcdef" }] }, ["x"], {
            limits: { maxBlocks: 9, maxChars: 5 },
            errors,
            link: () => null,
        });
        expect(codes(errors)).toEqual(["rich_text_too_long"]);
    });
});
