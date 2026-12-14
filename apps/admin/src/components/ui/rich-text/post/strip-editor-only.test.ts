import { checkPostDocument, POST_TEXT_CAPS } from "@raayti/composer/post";
import { describe, expect, it } from "vitest";

import { stripEditorOnly } from "./strip-editor-only";

const doc = (...content: object[]) => ({ type: "doc", content });

describe("stripEditorOnly", () => {
    it("keeps an image's stored attributes and drops the editor's", () => {
        const image = {
            type: "image",
            attrs: {
                src: "https://media.test/a.webp",
                alt: "لامپ",
                width: 1200,
                height: 800,
                size: "small",
                align: "end",
                caption: "",
                uploadId: null,
                fileId: "upload-1",
                media_id: 9,
            },
        };
        expect(stripEditorOnly(doc(image))).toEqual(
            doc({ type: "image", attrs: { media_id: 9, alt: "لامپ", size: "small", align: "end" } }),
        );
    });

    it("cuts an image's alt text and caption to the server's caps (a library alt text runs to 512)", () => {
        const image = {
            type: "image",
            attrs: { media_id: 9, alt: "آ".repeat(512), caption: "ز".repeat(400), size: "full", align: "center" },
        };
        const out = stripEditorOnly(doc(image));
        const attrs = (out.content[0] as { attrs: { alt: string; caption: string } }).attrs;
        expect(attrs.alt).toBe("آ".repeat(POST_TEXT_CAPS.alt));
        expect(attrs.caption).toBe("ز".repeat(POST_TEXT_CAPS.caption));
        expect(checkPostDocument(out).issues).toEqual([]);
    });

    it("never lets an uploading image (a blob: preview without a media id) out", () => {
        const uploading = {
            type: "image",
            attrs: { src: "blob:https://admin.test/1", media_id: null, uploadId: "u1", alt: null },
        };
        const dataUrl = { type: "image", attrs: { src: "data:image/png;base64,AAAA", alt: "x" } };
        const out = stripEditorOnly(doc(uploading, dataUrl, { type: "paragraph" }));
        expect(out).toEqual(doc({ type: "paragraph" }));
        expect(JSON.stringify(out)).not.toMatch(/blob:|data:/);
    });

    it("keeps a link mark's structured link only", () => {
        const link = { v: 1, kind: "product", id: 7 };
        const text = {
            type: "text",
            text: "گوشی",
            marks: [
                { type: "link", attrs: { link, href: "/product/7", target: "_blank", rel: "noopener nofollow", class: null } },
            ],
        };
        expect(stripEditorOnly(doc({ type: "paragraph", content: [text] }))).toEqual(
            doc({ type: "paragraph", content: [{ type: "text", text: "گوشی", marks: [{ type: "link", attrs: { link } }] }] }),
        );
    });

    it("reads a link from a bare href (autolink, paste) and drops one a post cannot store", () => {
        const marked = (href: string) => ({ type: "text", text: href, marks: [{ type: "link", attrs: { href, link: null } }] });
        expect(
            stripEditorOnly(doc({ type: "paragraph", content: [marked("https://example.com/x"), marked("mailto:a@b.c")] })),
        ).toEqual(
            doc({
                type: "paragraph",
                content: [
                    {
                        type: "text",
                        text: "https://example.com/x",
                        marks: [{ type: "link", attrs: { link: { v: 1, kind: "url", href: "https://example.com/x" } } }],
                    },
                    { type: "text", text: "mailto:a@b.c" },
                ],
            }),
        );
    });

    it("refuses a script link and keeps the text", () => {
        const text = {
            type: "text",
            text: "x",
            marks: [{ type: "bold" }, { type: "link", attrs: { href: "javascript:alert(1)" } }],
        };
        expect(stripEditorOnly(doc({ type: "paragraph", content: [text] }))).toEqual(
            doc({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "bold" }] }] }),
        );
    });

    it("omits null attributes and the defaults that say nothing", () => {
        expect(
            stripEditorOnly(
                doc(
                    { type: "paragraph", attrs: { textAlign: null } },
                    { type: "heading", attrs: { level: 3, textAlign: "start" }, content: [{ type: "text", text: "h" }] },
                    {
                        type: "orderedList",
                        attrs: { start: 1, type: null },
                        content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
                    },
                    {
                        type: "table",
                        content: [
                            {
                                type: "tableRow",
                                content: [
                                    {
                                        type: "tableCell",
                                        attrs: { colspan: 1, rowspan: 2, colwidth: [120] },
                                        content: [{ type: "paragraph" }],
                                    },
                                ],
                            },
                        ],
                    },
                    { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "a" }] },
                    { type: "blockquote", attrs: { cite: null }, content: [{ type: "paragraph" }] },
                    { type: "callout", attrs: { tone: "tip", title: "" }, content: [{ type: "paragraph" }] },
                    { type: "button", attrs: { label: "", link: null, variant: "primary", align: "start" } },
                    { type: "tocMarker", attrs: { title: "" } },
                ),
            ),
        ).toEqual(
            doc(
                { type: "paragraph" },
                { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "h" }] },
                { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
                {
                    type: "table",
                    content: [
                        {
                            type: "tableRow",
                            content: [{ type: "tableCell", attrs: { rowspan: 2 }, content: [{ type: "paragraph" }] }],
                        },
                    ],
                },
                { type: "codeBlock", content: [{ type: "text", text: "a" }] },
                { type: "blockquote", content: [{ type: "paragraph" }] },
                { type: "callout", attrs: { tone: "tip" }, content: [{ type: "paragraph" }] },
                { type: "button", attrs: { label: "", variant: "primary", align: "start" } },
                { type: "tocMarker" },
            ),
        );
    });

    it("puts marks in the composer's order and drops empty text and unknown nodes and marks", () => {
        const text = { type: "text", text: "a", marks: [{ type: "strike" }, { type: "highlight" }, { type: "bold" }] };
        expect(
            stripEditorOnly(
                doc(
                    { type: "paragraph", content: [{ type: "text", text: "" }, text] },
                    { type: "details", content: [] },
                    { type: "mention" },
                ),
            ),
        ).toEqual(
            doc({ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "bold" }, { type: "strike" }] }] }),
        );
    });

    it("keeps a later block's attributes as they are, without nulls", () => {
        expect(stripEditorOnly(doc({ type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ", caption: null } }))).toEqual(
            doc({ type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ" } }),
        );
    });

    it("gives an empty document one empty paragraph", () => {
        expect(stripEditorOnly({ type: "doc", content: [] })).toEqual(doc({ type: "paragraph" }));
        expect(stripEditorOnly({ type: "doc" })).toEqual(doc({ type: "paragraph" }));
    });
});
