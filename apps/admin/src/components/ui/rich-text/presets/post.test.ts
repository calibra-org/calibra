import {
    checkPostDocument,
    POST_CALLOUT_MAX_CHILDREN,
    POST_DEFAULTS,
    POST_MARKS,
    POST_NODES,
    type PostDocument,
} from "@raayti/composer/post";
import { Editor, getSchema } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";

import type { EditorKeyHandlers } from "../core/extensions";
import { insertCallout } from "../post/callout";
import { hasTocMarker, insertTocMarker, tocEntries } from "../post/toc-marker";

import { buildPostExtensions, maxListDepth, postDocument } from "./post";

const KEYS: { current: EditorKeyHandlers } = {
    current: { link: () => undefined, focusToolbar: () => undefined, escape: () => false },
};
const POST_KEYS = { current: { focusTitle: () => undefined } };

const extensions = () => buildPostExtensions({ placeholder: "متن", dir: "rtl", keys: KEYS, postKeys: POST_KEYS });
const schema = getSchema(extensions());

const editors: Editor[] = [];
function editor(content: PostDocument): Editor {
    const instance = new Editor({ extensions: extensions(), content });
    editors.push(instance);
    return instance;
}

afterEach(() => {
    while (editors.length > 0) editors.pop()?.destroy();
});

/**
 * One of every node and mark the editor has, in the stored shape (`checkPostDocument`'s canonical
 * form, plus the trailing empty paragraph the editor keeps and the validator trims).
 */
const SAMPLE: PostDocument = {
    type: "doc",
    content: [
        {
            type: "heading",
            attrs: { level: 2, textAlign: "center" },
            content: [{ type: "text", text: "راهنمای خرید" }],
        },
        {
            type: "paragraph",
            attrs: { textAlign: "end" },
            content: [
                { type: "text", text: "متن ", marks: [{ type: "bold" }, { type: "italic" }] },
                { type: "text", text: "زیرخط", marks: [{ type: "underline" }, { type: "strike" }] },
                { type: "text", text: "code", marks: [{ type: "code" }] },
                { type: "hardBreak" },
                { type: "text", text: "گوشی", marks: [{ type: "link", attrs: { link: { v: 1, kind: "product", id: 7 } } }] },
                { type: "text", text: " و " },
                {
                    type: "text",
                    text: "سایت",
                    marks: [{ type: "link", attrs: { link: { v: 1, kind: "url", href: "https://example.com/a" } } }],
                },
            ],
        },
        {
            type: "bulletList",
            content: [
                {
                    type: "listItem",
                    content: [
                        { type: "paragraph", content: [{ type: "text", text: "یک" }] },
                        {
                            type: "orderedList",
                            attrs: { start: 3 },
                            content: [
                                { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "سه" }] }] },
                            ],
                        },
                    ],
                },
            ],
        },
        {
            type: "blockquote",
            attrs: { cite: "سعدی" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "نقل" }] }],
        },
        { type: "horizontalRule" },
        { type: "codeBlock", attrs: { language: "css" }, content: [{ type: "text", text: "a { color: red; }\n<b>" }] },
        { type: "codeBlock", content: [{ type: "text", text: "plain" }] },
        {
            type: "table",
            content: [
                {
                    type: "tableRow",
                    content: [
                        {
                            type: "tableHeader",
                            attrs: { colspan: 2 },
                            content: [{ type: "paragraph", content: [{ type: "text", text: "سر" }] }],
                        },
                    ],
                },
                {
                    type: "tableRow",
                    content: [
                        { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "الف" }] }] },
                        { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "ب" }] }] },
                    ],
                },
            ],
        },
        { type: "image", attrs: { media_id: 12, alt: "لامپ", caption: "زیرنویس", size: "medium", align: "start" } },
        { type: "image", attrs: { media_id: 13, alt: "", size: "full", align: "center" } },
        {
            type: "callout",
            attrs: { tone: "warning", title: "توجه" },
            content: [
                { type: "paragraph", content: [{ type: "text", text: "هشدار" }] },
                { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
            ],
        },
        { type: "callout", attrs: { tone: "info" }, content: [{ type: "paragraph" }] },
        {
            type: "button",
            attrs: { label: "خرید", link: { v: 1, kind: "category", id: 3 }, variant: "secondary", align: "center" },
        },
        { type: "button", attrs: { label: "", variant: "primary", align: "start" } },
        { type: "tocMarker", attrs: { title: "فهرست" } },
        { type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ", caption: "ویدیو", start: 42 } },
        {
            type: "gallery",
            attrs: {
                items: [
                    { media_id: 3, alt: "یک", caption: "زیرنویس" },
                    { media_id: 4, alt: "" },
                ],
                layout: "grid",
                columns: 2,
            },
        },
        { type: "productCard", attrs: { product_id: 7, layout: "horizontal", note: "پیشنهاد ما" } },
        { type: "productGrid", attrs: { source: "manual", product_ids: [7, 8, 9], columns: 3, title: "محصولات" } },
        { type: "productGrid", attrs: { source: "collection", collection_id: 2, limit: 4, columns: 4 } },
        { type: "paragraph" },
    ],
};

describe("post preset schema", () => {
    it("has the composer's nodes and marks", () => {
        expect(Object.keys(schema.nodes).sort()).toEqual([...POST_NODES].sort());
        expect(Object.keys(schema.marks).sort()).toEqual([...POST_MARKS].sort());
    });

    it("fills the composer's defaults on a bare node", () => {
        expect(schema.nodes.image!.create().attrs).toMatchObject({
            media_id: null,
            size: POST_DEFAULTS.imageSize,
            align: POST_DEFAULTS.imageAlign,
            caption: "",
        });
        expect(schema.nodes.callout!.createAndFill()!.attrs).toEqual({ tone: POST_DEFAULTS.calloutTone, title: "" });
        expect(schema.nodes.button!.create().attrs).toEqual({
            label: "",
            link: null,
            variant: POST_DEFAULTS.buttonVariant,
            align: POST_DEFAULTS.buttonAlign,
        });
        expect(schema.nodes.tocMarker!.create().attrs).toEqual({ title: "" });
        expect(schema.nodes.codeBlock!.create().attrs).toEqual({ language: null });
        expect(schema.nodes.blockquote!.createAndFill()!.attrs).toEqual({ cite: null });
        expect(schema.marks.link!.create().attrs).toMatchObject({ link: null, href: null });
    });

    it("keeps top-level blocks out of lists, callouts, quotes and table cells", () => {
        const heading = { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "h" }] };
        const image = { type: "image", attrs: { media_id: 1, alt: "" } };
        const paragraph = { type: "paragraph", content: [{ type: "text", text: "p" }] };
        const invalid = [
            { type: "bulletList", content: [{ type: "listItem", content: [paragraph, heading] }] },
            { type: "callout", content: [image] },
            { type: "callout", content: [{ type: "codeBlock" }] },
            { type: "blockquote", content: [{ type: "bulletList", content: [{ type: "listItem", content: [paragraph] }] }] },
            { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [heading] }] }] },
        ];
        for (const json of invalid) {
            expect(() => schema.nodeFromJSON({ type: "doc", content: [json] }).check(), JSON.stringify(json)).toThrow();
        }
        expect(() => schema.nodeFromJSON(SAMPLE).check()).not.toThrow();
    });

    it("caps a callout at the composer's child limit", () => {
        const paragraphs = (count: number) => Array.from({ length: count }, () => ({ type: "paragraph" }));
        const callout = (count: number) => ({ type: "doc", content: [{ type: "callout", content: paragraphs(count) }] });
        expect(() => schema.nodeFromJSON(callout(POST_CALLOUT_MAX_CHILDREN)).check()).not.toThrow();
        expect(() => schema.nodeFromJSON(callout(POST_CALLOUT_MAX_CHILDREN + 1)).check()).toThrow();
    });
});

describe("post preset document", () => {
    it("loads a stored document and gives back the same document", () => {
        expect(postDocument(editor(SAMPLE))).toEqual(SAMPLE);
    });

    it("gives back what the API's validator accepts, changed only by its trailing-paragraph trim", () => {
        const { doc, issues } = checkPostDocument(postDocument(editor(SAMPLE)));
        expect(issues).toEqual([]);
        expect(doc).toEqual({ ...SAMPLE, content: SAMPLE.content.slice(0, -1) });
    });

    it("keeps every stored attribute through its HTML form (a copy and paste inside the editor)", () => {
        const html = editor(SAMPLE).getHTML();
        const pasted = new Editor({ extensions: extensions(), content: html });
        editors.push(pasted);
        expect(postDocument(pasted)).toEqual(SAMPLE);
    });

    it("stores an empty editor as one empty paragraph", () => {
        expect(postDocument(editor({ type: "doc", content: [{ type: "paragraph" }] }))).toEqual({
            type: "doc",
            content: [{ type: "paragraph" }],
        });
    });

    it("wraps the current paragraph in a callout, or inserts one where it cannot wrap", () => {
        const instance = editor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "نکته" }] }] });
        instance.commands.setTextSelection(2);
        expect(insertCallout(instance, "tip")).toBe(true);
        expect(postDocument(instance).content[0]).toEqual({
            type: "callout",
            attrs: { tone: "tip" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "نکته" }] }],
        });
    });

    it("allows one table of contents", () => {
        const instance = editor({ type: "doc", content: [{ type: "paragraph" }] });
        expect(insertTocMarker(instance)).toBe(true);
        expect(hasTocMarker(instance.state.doc)).toBe(true);
        expect(insertTocMarker(instance)).toBe(false);
    });

    it("previews the H2 / H3 outline for the table of contents", () => {
        const instance = editor(SAMPLE);
        instance.commands.insertContentAt(0, [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "زیر" }] },
            { type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "ریز" }] },
        ]);
        expect(tocEntries(instance.state.doc)).toEqual([
            { level: 3, text: "زیر" },
            { level: 2, text: "راهنمای خرید" },
        ]);
    });

    it("reads a pasted link's address into a structured link and drops one a post cannot store", () => {
        const instance = new Editor({
            extensions: extensions(),
            content:
                '<p><a href="/category/12">دسته</a> <a href="https://shop.test/x">بیرون</a> <a href="mailto:a@b.c">نامه</a></p>',
        });
        editors.push(instance);
        expect(postDocument(instance).content[0]).toEqual({
            type: "paragraph",
            content: [
                { type: "text", text: "دسته", marks: [{ type: "link", attrs: { link: { v: 1, kind: "category", id: 12 } } }] },
                { type: "text", text: " " },
                {
                    type: "text",
                    text: "بیرون",
                    marks: [{ type: "link", attrs: { link: { v: 1, kind: "url", href: "https://shop.test/x" } } }],
                },
                { type: "text", text: " نامه" },
            ],
        });
    });
    it("stores only the post's code languages", () => {
        const instance = editor({
            type: "doc",
            content: [
                { type: "codeBlock", attrs: { language: "js" }, content: [{ type: "text", text: "a" }] },
                { type: "codeBlock", attrs: { language: "css" }, content: [{ type: "text", text: "b" }] },
            ],
        } as unknown as PostDocument);
        expect(postDocument(instance).content).toEqual([
            { type: "codeBlock", content: [{ type: "text", text: "a" }] },
            { type: "codeBlock", attrs: { language: "css" }, content: [{ type: "text", text: "b" }] },
        ]);
    });

    it("removes a second table of contents that arrives by paste, keeping the first", () => {
        const instance = editor({
            type: "doc",
            content: [{ type: "tocMarker", attrs: { title: "اول" } }, { type: "paragraph" }],
        });
        instance.commands.insertContentAt(instance.state.doc.content.size, '<div data-toc-marker="" data-title="دوم"></div>');
        expect(postDocument(instance).content.filter((block) => block.type === "tocMarker")).toEqual([
            { type: "tocMarker", attrs: { title: "اول" } },
        ]);
    });

    it("leaves ⌘⏎ to the publish shortcut and breaks a line on Shift+Enter", () => {
        const instance = editor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "متن" }] }] });
        instance.commands.setTextSelection(3);
        const mac = /Mac|iP(hone|[oa]d)/.test(navigator.platform);
        const press = (init: KeyboardEventInit) =>
            instance.view.someProp("handleKeyDown", (handle) =>
                handle(instance.view, new KeyboardEvent("keydown", { key: "Enter", ...init })),
            ) ?? false;
        expect(press(mac ? { metaKey: true } : { ctrlKey: true })).toBe(false);
        expect(JSON.stringify(instance.getJSON())).not.toContain("hardBreak");
        expect(press({ shiftKey: true })).toBe(true);
        expect(JSON.stringify(instance.getJSON())).toContain("hardBreak");
    });

    it("refuses to nest lists deeper than the server allows", () => {
        const nested = (depth: number): object => ({
            type: "bulletList",
            content: [
                {
                    type: "listItem",
                    content: [
                        { type: "paragraph", content: [{ type: "text", text: `d${depth}` }] },
                        ...(depth > 1 ? [nested(depth - 1)] : []),
                    ],
                },
                { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] },
            ],
        });
        const sinkInnermost = (depth: number) => {
            const instance = editor({ type: "doc", content: [nested(depth)] } as unknown as PostDocument);
            let innermost = 0;
            instance.state.doc.descendants((node, pos) => {
                if (innermost === 0 && node.type.name === "paragraph" && node.textContent === "x") innermost = pos + 1;
            });
            instance.commands.setTextSelection(innermost);
            instance.commands.sinkListItem("listItem");
            return maxListDepth(instance.state.doc);
        };
        expect(sinkInnermost(3)).toBe(4);
        expect(sinkInnermost(4)).toBe(4);
    });
});
