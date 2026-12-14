import { describe, expect, it } from "vitest";

import { checkPostDocument, type PostIssueCode } from "./check";
import {
    POST_CODE_MAX_CHARS,
    POST_DOC_MAX_BYTES,
    POST_GALLERY_MIN_ITEMS,
    POST_GRID_MAX,
    POST_LIST_MAX_DEPTH,
    POST_MAX_BLOCKS,
    POST_MAX_EMBEDS,
    POST_MAX_GALLERY_ITEMS,
    POST_MAX_MEDIA_REFS,
    POST_MAX_PRODUCT_REFS,
    POST_MAX_TEXT_CHARS,
    POST_TABLE_MAX_COLS,
    POST_TABLE_MAX_ROWS,
    POST_TEXT_CAPS,
    RESERVED_POST_NODES,
    type PostDocument,
} from "./model";
import { samplePostDocument } from "./sample";

function doc(...content: unknown[]): unknown {
    return { type: "doc", content };
}

function p(text: string, marks?: unknown[]): unknown {
    return { type: "paragraph", content: [marks ? { type: "text", text, marks } : { type: "text", text }] };
}

function codes(raw: unknown): PostIssueCode[] {
    return checkPostDocument(raw).issues.map((issue) => issue.code);
}

function only(raw: unknown): { code: PostIssueCode; path: string } {
    const { issues } = checkPostDocument(raw);
    expect(issues).toHaveLength(1);
    return { code: issues[0]!.code, path: issues[0]!.path };
}

function repeat<T>(count: number, make: (index: number) => T): T[] {
    return Array.from({ length: count }, (_, index) => make(index));
}

describe("checkPostDocument: the sample document", () => {
    it("accepts one of every node and mark unchanged", () => {
        const sample = samplePostDocument();
        const { doc: out, issues } = checkPostDocument(sample);
        expect(issues).toEqual([]);
        expect(out).toEqual(sample);
    });

    it("is idempotent", () => {
        const once = checkPostDocument(samplePostDocument()).doc;
        expect(checkPostDocument(once).doc).toEqual(once);
    });
});

describe("checkPostDocument: document shape", () => {
    it.each([null, "doc", [], { type: "paragraph", content: [] }, { type: "doc" }, { type: "doc", content: {} }])(
        "refuses %j as E_POST_INVALID",
        (raw) => {
            expect(only(raw)).toEqual({ code: "E_POST_INVALID", path: "" });
        },
    );

    it("normalizes an empty document to one empty paragraph", () => {
        expect(checkPostDocument(doc())).toEqual({ doc: { type: "doc", content: [{ type: "paragraph" }] }, issues: [] });
    });

    it("trims trailing empty paragraphs but keeps inner ones", () => {
        const out = checkPostDocument(
            doc(p("a"), { type: "paragraph" }, p("b"), { type: "paragraph", content: [] }, { type: "paragraph" }),
        ).doc;
        expect(out.content).toEqual([p("a"), { type: "paragraph" }, p("b")]);
    });

    it("refuses an unknown node with its path", () => {
        expect(only(doc(p("a"), { type: "iframe", attrs: { src: "https://evil" } }))).toEqual({
            code: "E_POST_NODE_UNKNOWN",
            path: "content.1",
        });
    });

    it.each(RESERVED_POST_NODES)("refuses the reserved %s node", (type) => {
        expect(only(doc({ type, content: [] })).code).toBe("E_POST_NODE_UNKNOWN");
    });

    it.each([
        ["a list item at the top", doc({ type: "listItem", content: [p("x")] }), "content.0"],
        ["text at the top", doc({ type: "text", text: "x" }), "content.0"],
        [
            "an image in a list item",
            doc({
                type: "bulletList",
                content: [{ type: "listItem", content: [p("x"), { type: "image", attrs: { media_id: 1 } }] }],
            }),
            "content.0.content.0.content.1",
        ],
        [
            "a heading in a blockquote",
            doc({ type: "blockquote", content: [{ type: "heading", attrs: { level: 2 } }] }),
            "content.0.content.0",
        ],
        ["a table in a callout", doc({ type: "callout", content: [{ type: "table", content: [] }] }), "content.0.content.0"],
        [
            "an image inside a paragraph",
            doc({ type: "paragraph", content: [{ type: "image", attrs: { media_id: 1 } }] }),
            "content.0.content.0",
        ],
        ["a paragraph in a code block", doc({ type: "codeBlock", content: [{ type: "paragraph" }] }), "content.0.content.0"],
    ])("refuses %s as misplaced", (_, raw, path) => {
        expect(only(raw)).toEqual({ code: "E_POST_NODE_MISPLACED", path });
    });

    it.each([
        ["an empty list", doc({ type: "bulletList", content: [] })],
        [
            "a list item starting with a list",
            doc({
                type: "bulletList",
                content: [
                    { type: "listItem", content: [{ type: "bulletList", content: [{ type: "listItem", content: [p("x")] }] }] },
                ],
            }),
        ],
        ["an empty blockquote", doc({ type: "blockquote" })],
        ["an empty callout", doc({ type: "callout", attrs: { tone: "info" }, content: [] })],
        ["an empty table", doc({ type: "table", content: [] })],
    ])("refuses %s", (_, raw) => {
        expect(codes(raw)).toContain("E_POST_CONTENT_INVALID");
    });

    it("drops unknown and null attributes", () => {
        const out = checkPostDocument(
            doc(
                {
                    type: "paragraph",
                    attrs: { textAlign: null, class: "x", style: "color:red" },
                    content: [{ type: "text", text: "a" }],
                },
                { type: "image", attrs: { media_id: 5, alt: null, src: "blob:x", uploadId: "u1", caption: null } },
            ),
        );
        expect(out.issues).toEqual([]);
        expect(out.doc.content).toEqual([
            p("a"),
            { type: "image", attrs: { media_id: 5, alt: "", size: "full", align: "center" } },
        ]);
    });

    it("merges neighbouring text with the same marks and drops empty text", () => {
        const out = checkPostDocument(
            doc({
                type: "paragraph",
                content: [
                    { type: "text", text: "a", marks: [{ type: "italic" }, { type: "bold" }] },
                    { type: "text", text: "" },
                    { type: "text", text: "b", marks: [{ type: "bold" }, { type: "italic" }] },
                    { type: "text", text: "c" },
                ],
            }),
        );
        expect(out.doc.content[0]).toEqual({
            type: "paragraph",
            content: [
                { type: "text", text: "ab", marks: [{ type: "bold" }, { type: "italic" }] },
                { type: "text", text: "c" },
            ],
        });
    });
});

describe("checkPostDocument: text and marks", () => {
    it.each([
        ["<script>alert(1)</script>", "E_POST_TEXT_HTML"],
        ["<img src=x onerror=alert(1)>", "E_POST_TEXT_HTML"],
        ["<iframe src='https://evil'></iframe>", "E_POST_TEXT_HTML"],
        ["a‮b", "E_POST_TEXT_CONTROL"],
        ["a\u0007b", "E_POST_TEXT_CONTROL"],
        ["a\nb", "E_POST_TEXT_CONTROL"],
    ] as const)("refuses %j in a paragraph", (text, code) => {
        expect(only(doc(p(text)))).toEqual({ code, path: "content.0.content.0.text" });
    });

    it("keeps markup and newlines in a code block as text, but not bidi overrides", () => {
        const code = "<script>alert(1)</script>\n<iframe></iframe>";
        const out = checkPostDocument(doc({ type: "codeBlock", content: [{ type: "text", text: code }] }));
        expect(out.issues).toEqual([]);
        expect(out.doc.content[0]).toEqual({ type: "codeBlock", content: [{ type: "text", text: code }] });
        expect(codes(doc({ type: "codeBlock", content: [{ type: "text", text: "a‮b" }] }))).toEqual(["E_POST_TEXT_CONTROL"]);
        expect(codes(doc({ type: "codeBlock", content: [{ type: "text", text: "a", marks: [{ type: "bold" }] }] }))).toEqual([
            "E_POST_MARK_INVALID",
        ]);
    });

    it("refuses a code block past its cap, at the boundary", () => {
        const block = (length: number) => doc({ type: "codeBlock", content: [{ type: "text", text: "x".repeat(length) }] });
        expect(codes(block(POST_CODE_MAX_CHARS))).toEqual([]);
        expect(codes(block(POST_CODE_MAX_CHARS + 1))).toEqual(["E_POST_LIMIT_CODE"]);
    });

    it("refuses an unknown mark", () => {
        expect(only(doc(p("a", [{ type: "textStyle", attrs: { color: "red" } }])))).toEqual({
            code: "E_POST_MARK_UNKNOWN",
            path: "content.0.content.0.marks.0",
        });
    });

    it("keeps a structured link and drops the editor's href attributes", () => {
        const link = { v: 1, kind: "category", id: 7 };
        const out = checkPostDocument(
            doc(p("x", [{ type: "link", attrs: { link, href: "/category/7", target: "_blank", rel: "x" } }])),
        );
        expect(out.issues).toEqual([]);
        expect(out.doc.content[0]).toEqual(p("x", [{ type: "link", attrs: { link } }]));
    });

    it.each([
        ["a javascript: url", { kind: "url", href: "javascript:alert(1)" }],
        ["a data: url", { kind: "url", href: "data:text/html,<script>alert(1)</script>" }],
        ["a protocol-relative url", { kind: "url", href: "//evil.example" }],
        ["an unknown kind", { kind: "script", id: 1 }],
        ["a bare href string", "https://example.com"],
        ["no link at all", undefined],
    ])("refuses %s", (_, link) => {
        expect(only(doc(p("x", [{ type: "link", attrs: { link } }])))).toEqual({
            code: "E_POST_LINK_INVALID",
            path: "content.0.content.0.marks.0.attrs.link",
        });
    });

    it("uses the caller's link reader", () => {
        const seen: string[] = [];
        const out = checkPostDocument(doc(p("x", [{ type: "link", attrs: { link: { kind: "product", id: 3 } } }])), {
            link: (raw, path) => {
                seen.push(path);
                return null;
            },
        });
        expect(seen).toEqual(["content.0.content.0.marks.0.attrs.link"]);
        expect(out.issues.map((issue) => issue.code)).toEqual(["E_POST_LINK_INVALID"]);
    });

    it("counts text at the boundary", () => {
        const chunk = 10_000;
        const blocks = (total: number) =>
            doc(...repeat(Math.ceil(total / chunk), (index) => p("x".repeat(Math.min(chunk, total - index * chunk)))));
        expect(codes(blocks(POST_MAX_TEXT_CHARS))).toEqual([]);
        expect(codes(blocks(POST_MAX_TEXT_CHARS + 1))).toEqual(["E_POST_LIMIT_TEXT"]);
    });
});

describe("checkPostDocument: block attributes", () => {
    it.each([1, 5, "2", null])("refuses heading level %j", (level) => {
        expect(only(doc({ type: "heading", attrs: { level } })).code).toBe("E_POST_ATTR_INVALID");
    });

    it("reads text alignment: start is the default, left is refused", () => {
        const out = checkPostDocument(doc({ type: "paragraph", attrs: { textAlign: "start" } }, p("x")));
        expect(out.doc.content[0]).toEqual({ type: "paragraph" });
        expect(only(doc({ type: "paragraph", attrs: { textAlign: "left" } })).path).toBe("content.0.attrs.textAlign");
    });

    it("bounds the ordered list start", () => {
        expect(
            checkPostDocument(
                doc({ type: "orderedList", attrs: { start: 1 }, content: [{ type: "listItem", content: [p("x")] }] }),
            ).doc.content[0],
        ).toEqual({
            type: "orderedList",
            content: [{ type: "listItem", content: [p("x")] }],
        });
        expect(
            codes(doc({ type: "orderedList", attrs: { start: 9999 }, content: [{ type: "listItem", content: [p("x")] }] })),
        ).toEqual([]);
        expect(
            codes(doc({ type: "orderedList", attrs: { start: 10_000 }, content: [{ type: "listItem", content: [p("x")] }] })),
        ).toEqual(["E_POST_ATTR_INVALID"]);
        expect(
            codes(doc({ type: "orderedList", attrs: { start: 0 }, content: [{ type: "listItem", content: [p("x")] }] })),
        ).toEqual(["E_POST_ATTR_INVALID"]);
    });

    it("nests lists up to the depth cap", () => {
        const nested = (depth: number): unknown =>
            depth === 1
                ? { type: "bulletList", content: [{ type: "listItem", content: [p("x")] }] }
                : { type: "bulletList", content: [{ type: "listItem", content: [p("x"), nested(depth - 1)] }] };
        expect(codes(doc(nested(POST_LIST_MAX_DEPTH)))).toEqual([]);
        expect(codes(doc(nested(POST_LIST_MAX_DEPTH + 1)))).toEqual(["E_POST_LIMIT_DEPTH"]);
    });

    it("validates images", () => {
        for (const media_id of [0, -1, 1.5, "5", null, "data:image/png;base64,AAAA"]) {
            expect(only(doc({ type: "image", attrs: { media_id } }))).toEqual({
                code: "E_POST_ATTR_INVALID",
                path: "content.0.attrs.media_id",
            });
        }
        expect(only(doc({ type: "image", attrs: { media_id: 1, size: "huge" } })).path).toBe("content.0.attrs.size");
        expect(only(doc({ type: "image", attrs: { media_id: 1, align: "left" } })).path).toBe("content.0.attrs.align");
        expect(codes(doc({ type: "image", attrs: { media_id: 1, alt: "a".repeat(POST_TEXT_CAPS.alt) } }))).toEqual([]);
        expect(only(doc({ type: "image", attrs: { media_id: 1, alt: "a".repeat(POST_TEXT_CAPS.alt + 1) } }))).toEqual({
            code: "E_POST_TEXT_TOO_LONG",
            path: "content.0.attrs.alt",
        });
        expect(only(doc({ type: "image", attrs: { media_id: 1, caption: "<b>x</b>" } })).code).toBe("E_POST_TEXT_HTML");
    });

    it("validates callouts", () => {
        expect(checkPostDocument(doc({ type: "callout", content: [p("x")] })).doc.content[0]).toEqual({
            type: "callout",
            attrs: { tone: "info" },
            content: [p("x")],
        });
        expect(only(doc({ type: "callout", attrs: { tone: "loud" }, content: [p("x")] })).path).toBe("content.0.attrs.tone");
        expect(codes(doc({ type: "callout", content: repeat(20, () => p("x")) }))).toEqual([]);
        expect(codes(doc({ type: "callout", content: repeat(21, () => p("x")) }))).toEqual(["E_POST_CONTENT_INVALID"]);
    });

    it("validates embeds through the provider patterns", () => {
        expect(codes(doc({ type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ" } }))).toEqual([]);
        expect(codes(doc({ type: "embed", attrs: { provider: "aparat", id: "AbC12" } }))).toEqual([]);
        expect(only(doc({ type: "embed", attrs: { provider: "vimeo", id: "1" } }))).toEqual({
            code: "E_POST_EMBED_INVALID",
            path: "content.0.attrs.provider",
        });
        for (const id of ["short", 'dQw4w9WgXcQ"><script>', "https://youtu.be/dQw4w9WgXcQ", 5]) {
            expect(only(doc({ type: "embed", attrs: { provider: "youtube", id } }))).toEqual({
                code: "E_POST_EMBED_INVALID",
                path: "content.0.attrs.id",
            });
        }
        expect(only(doc({ type: "embed", attrs: { provider: "aparat", id: "ab/../x" } })).code).toBe("E_POST_EMBED_INVALID");
    });

    it("keeps the start offset for YouTube only, and drops zero", () => {
        expect(
            checkPostDocument(doc({ type: "embed", attrs: { provider: "aparat", id: "AbC12", start: 30 } })).doc.content[0],
        ).toEqual({
            type: "embed",
            attrs: { provider: "aparat", id: "AbC12" },
        });
        expect(
            checkPostDocument(doc({ type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ", start: 0 } })).doc.content[0],
        ).toEqual({
            type: "embed",
            attrs: { provider: "youtube", id: "dQw4w9WgXcQ" },
        });
        expect(codes(doc({ type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ", start: -1 } }))).toEqual([
            "E_POST_ATTR_INVALID",
        ]);
    });

    it("bounds gallery items and drops columns for a carousel", () => {
        const gallery = (count: number, extra: Record<string, unknown> = {}) =>
            doc({ type: "gallery", attrs: { items: repeat(count, (index) => ({ media_id: index + 1, alt: "a" })), ...extra } });
        expect(codes(gallery(POST_GALLERY_MIN_ITEMS))).toEqual([]);
        expect(codes(gallery(POST_MAX_GALLERY_ITEMS))).toEqual([]);
        expect(codes(gallery(POST_GALLERY_MIN_ITEMS - 1))).toEqual(["E_POST_ATTR_INVALID"]);
        expect(codes(gallery(POST_MAX_GALLERY_ITEMS + 1))).toEqual(["E_POST_ATTR_INVALID"]);
        expect(checkPostDocument(gallery(2, { layout: "carousel", columns: 3 })).doc.content[0]).toMatchObject({
            attrs: { layout: "carousel" },
        });
        expect(checkPostDocument(gallery(2, { layout: "carousel", columns: 3 })).doc.content[0]).not.toHaveProperty(
            "attrs.columns",
        );
        expect(checkPostDocument(gallery(2)).doc.content[0]).toMatchObject({ attrs: { layout: "grid", columns: 3 } });
        expect(only(doc({ type: "gallery", attrs: { items: [{ media_id: 1, alt: "" }, { media_id: "x" }] } })).path).toBe(
            "content.0.attrs.items.1.media_id",
        );
    });

    it("validates product cards", () => {
        expect(only(doc({ type: "productCard", attrs: { product_id: 0 } })).path).toBe("content.0.attrs.product_id");
        expect(checkPostDocument(doc({ type: "productCard", attrs: { product_id: 4 } })).doc.content[0]).toEqual({
            type: "productCard",
            attrs: { product_id: 4, layout: "horizontal" },
        });
        expect(
            only(doc({ type: "productCard", attrs: { product_id: 4, note: "n".repeat(POST_TEXT_CAPS.productNote + 1) } })).code,
        ).toBe("E_POST_TEXT_TOO_LONG");
    });

    it("validates product grids per source", () => {
        const manual = (ids: unknown) => doc({ type: "productGrid", attrs: { source: "manual", product_ids: ids } });
        expect(codes(manual([1, 2]))).toEqual([]);
        expect(codes(manual(repeat(POST_GRID_MAX, (index) => index + 1)))).toEqual([]);
        expect(codes(manual([1]))).toEqual(["E_POST_ATTR_INVALID"]);
        expect(codes(manual(repeat(POST_GRID_MAX + 1, (index) => index + 1)))).toEqual(["E_POST_ATTR_INVALID"]);
        expect(codes(manual([1, "2"]))).toEqual(["E_POST_ATTR_INVALID"]);
        expect(
            checkPostDocument(
                doc({ type: "productGrid", attrs: { source: "manual", product_ids: [1, 2], collection_id: 9, limit: 3 } }),
            ).doc.content[0],
        ).toEqual({
            type: "productGrid",
            attrs: { source: "manual", product_ids: [1, 2], columns: 3 },
        });
        expect(
            checkPostDocument(
                doc({ type: "productGrid", attrs: { source: "collection", collection_id: 9, product_ids: [1, 2] } }),
            ).doc.content[0],
        ).toEqual({
            type: "productGrid",
            attrs: { source: "collection", collection_id: 9, limit: 4, columns: 3 },
        });
        expect(only(doc({ type: "productGrid", attrs: { source: "collection" } })).path).toBe("content.0.attrs.collection_id");
        expect(only(doc({ type: "productGrid", attrs: { source: "collection", collection_id: 9, limit: 9 } })).path).toBe(
            "content.0.attrs.limit",
        );
        expect(only(doc({ type: "productGrid", attrs: { source: "manual", product_ids: [1, 2], columns: 5 } })).path).toBe(
            "content.0.attrs.columns",
        );
    });

    it("keeps an unfinished button and refuses a bad button link", () => {
        expect(checkPostDocument(doc({ type: "button", attrs: {} })).doc.content[0]).toEqual({
            type: "button",
            attrs: { label: "", variant: "primary", align: "start" },
        });
        expect(only(doc({ type: "button", attrs: { label: "Go", link: { kind: "url", href: "javascript:alert(1)" } } }))).toEqual(
            {
                code: "E_POST_LINK_INVALID",
                path: "content.0.attrs.link",
            },
        );
        expect(only(doc({ type: "button", attrs: { label: "x".repeat(POST_TEXT_CAPS.buttonLabel + 1) } })).code).toBe(
            "E_POST_TEXT_TOO_LONG",
        );
    });

    it("allows one table-of-contents marker", () => {
        expect(codes(doc({ type: "tocMarker" }))).toEqual([]);
        expect(only(doc({ type: "tocMarker" }, p("x"), { type: "tocMarker" }))).toEqual({
            code: "E_POST_TOC_DUPLICATE",
            path: "content.2",
        });
    });
});

describe("checkPostDocument: tables", () => {
    const cell = (attrs?: Record<string, unknown>) => ({ type: "tableCell", ...(attrs ? { attrs } : {}), content: [p("x")] });
    const row = (cells: unknown[]) => ({ type: "tableRow", content: cells });

    it("drops colwidth and spans of 1, keeps larger spans", () => {
        const out = checkPostDocument(
            doc({ type: "table", content: [row([cell({ colspan: 1, rowspan: 2, colwidth: [100] })])] }),
        );
        expect(out.issues).toEqual([]);
        expect(out.doc.content[0]).toEqual({
            type: "table",
            content: [row([{ type: "tableCell", attrs: { rowspan: 2 }, content: [p("x")] }])],
        });
    });

    it("bounds columns, rows and spans at the boundary", () => {
        expect(codes(doc({ type: "table", content: [row(repeat(POST_TABLE_MAX_COLS, () => cell()))] }))).toEqual([]);
        expect(codes(doc({ type: "table", content: [row(repeat(POST_TABLE_MAX_COLS + 1, () => cell()))] }))).toEqual([
            "E_POST_LIMIT_TABLE",
        ]);
        expect(codes(doc({ type: "table", content: [row([cell({ colspan: 20 }), cell()])] }))).toEqual(["E_POST_LIMIT_TABLE"]);
        expect(codes(doc({ type: "table", content: repeat(POST_TABLE_MAX_ROWS, () => row([cell()])) }))).toEqual([]);
        expect(codes(doc({ type: "table", content: repeat(POST_TABLE_MAX_ROWS + 1, () => row([cell()])) }))).toEqual([
            "E_POST_LIMIT_TABLE",
        ]);
        expect(codes(doc({ type: "table", content: [row([cell({ rowspan: 51 })])] }))).toEqual(["E_POST_ATTR_INVALID"]);
    });
});

describe("checkPostDocument: document caps", () => {
    it("bounds top-level blocks", () => {
        expect(codes(doc(...repeat(POST_MAX_BLOCKS, () => p("x"))))).toEqual([]);
        expect(only(doc(...repeat(POST_MAX_BLOCKS + 1, () => p("x"))))).toEqual({ code: "E_POST_LIMIT_BLOCKS", path: "content" });
    });

    it("bounds media references", () => {
        const images = (count: number) => repeat(count, (index) => ({ type: "image", attrs: { media_id: index + 1 } }));
        expect(codes(doc(...images(POST_MAX_MEDIA_REFS)))).toEqual([]);
        expect(only(doc(...images(POST_MAX_MEDIA_REFS + 1)))).toEqual({
            code: "E_POST_LIMIT_MEDIA",
            path: `content.${POST_MAX_MEDIA_REFS}`,
        });
    });

    it("bounds product references across cards and grids", () => {
        const cards = (count: number) => repeat(count, (index) => ({ type: "productCard", attrs: { product_id: index + 1 } }));
        expect(codes(doc(...cards(POST_MAX_PRODUCT_REFS)))).toEqual([]);
        expect(codes(doc(...cards(POST_MAX_PRODUCT_REFS + 1)))).toEqual(["E_POST_LIMIT_PRODUCTS"]);
        expect(
            codes(
                doc(...cards(POST_MAX_PRODUCT_REFS - 1), {
                    type: "productGrid",
                    attrs: { source: "manual", product_ids: [1, 2] },
                }),
            ),
        ).toEqual(["E_POST_LIMIT_PRODUCTS"]);
    });

    it("bounds embeds", () => {
        const embeds = (count: number) => repeat(count, () => ({ type: "embed", attrs: { provider: "aparat", id: "AbC12" } }));
        expect(codes(doc(...embeds(POST_MAX_EMBEDS)))).toEqual([]);
        expect(codes(doc(...embeds(POST_MAX_EMBEDS + 1)))).toEqual(["E_POST_LIMIT_EMBEDS"]);
    });

    it("bounds the canonical byte size", () => {
        const emptyCell = { type: "tableCell", content: [{ type: "paragraph" }] };
        const table = {
            type: "table",
            content: repeat(POST_TABLE_MAX_ROWS, () => ({
                type: "tableRow",
                content: repeat(POST_TABLE_MAX_COLS, () => emptyCell),
            })),
        };
        expect(codes(doc(table))).toEqual([]);
        const result = checkPostDocument(doc(table, table));
        expect(result.issues.map((issue) => issue.code)).toContain("E_POST_LIMIT_BYTES");
        expect(result.issues.find((issue) => issue.code === "E_POST_LIMIT_BYTES")?.params).toEqual({ max: POST_DOC_MAX_BYTES });
    });
});

describe("checkPostDocument: normalizer idempotence", () => {
    const messy: unknown = doc(
        {
            type: "paragraph",
            attrs: { textAlign: "start", foo: 1 },
            content: [
                { type: "text", text: "a" },
                { type: "text", text: "b" },
            ],
        },
        { type: "image", attrs: { media_id: 3, alt: "  spaced   alt  ", size: null } },
        {
            type: "gallery",
            attrs: { items: [{ media_id: 1, alt: "x", extra: true }, { media_id: 2 }], layout: "carousel", columns: 2 },
        },
        { type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [p("x")] }] },
        { type: "paragraph" },
    );

    it("check(check(x)) equals check(x)", () => {
        const once = checkPostDocument(messy);
        expect(once.issues).toEqual([]);
        const twice = checkPostDocument(once.doc);
        expect(twice.issues).toEqual([]);
        expect(twice.doc).toEqual(once.doc);
        expect((once.doc.content[1] as PostDocument["content"][number] & { attrs: { alt: string } }).attrs.alt).toBe(
            "spaced alt",
        );
    });
});
