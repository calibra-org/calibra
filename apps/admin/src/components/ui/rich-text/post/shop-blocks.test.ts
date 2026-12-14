import type { PostDocument } from "@raayti/composer/post";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { postDocument } from "../presets/post";

import { embedToLink, insertEmbed, replaceEmbed } from "./embed";
import type { EmbedPasteHandlers } from "./embed-paste";
import { addGalleryImages, insertGallery } from "./gallery";
import { insertProductCard } from "./product-card";
import { insertProductGrid } from "./product-grid";
import { forgetSlashItems, runSlashItem, SLASH_ITEMS, slashItemAvailable } from "./slash-menu";
import { stripEditorOnly } from "./strip-editor-only";
import { destroyTestEditors, paragraph, testEditor } from "./test-editor";

afterEach(destroyTestEditors);
beforeEach(forgetSlashItems);

const doc = (...content: object[]) => ({ type: "doc", content }) as PostDocument;
const YT = "dQw4w9WgXcQ";

/** The one top-level block's editor attributes. */
function onlyAttrs(editor: ReturnType<typeof testEditor>): Record<string, unknown> {
    return editor.state.doc.firstChild!.attrs;
}

describe("shop block defaults", () => {
    it.each([
        ["embed", { provider: null, id: null, caption: "", start: null }],
        ["gallery", { items: [], layout: "grid", columns: 3 }],
        ["productCard", { product_id: null, layout: "horizontal", note: "" }],
        ["productGrid", { source: "manual", product_ids: [], collection_id: null, limit: 4, columns: 3, title: "" }],
    ])("%s starts from the composer's defaults", (type, attrs) => {
        const editor = testEditor(doc(paragraph()));
        editor.commands.insertContent({ type });
        expect(onlyAttrs(editor)).toEqual(attrs);
    });
});

describe("storing shop blocks", () => {
    it("stores complete blocks in the composer's shape", () => {
        const editor = testEditor(
            doc(
                { type: "embed", attrs: { provider: "youtube", id: YT, start: 90, caption: "" } },
                { type: "embed", attrs: { provider: "aparat", id: "AbC12", start: 30, caption: "زیرنویس" } },
                {
                    type: "gallery",
                    attrs: {
                        items: [
                            { media_id: 1, alt: "a", caption: "" },
                            { media_id: 2, alt: "", caption: "c" },
                        ],
                        layout: "carousel",
                        columns: 2,
                    },
                },
                { type: "productCard", attrs: { product_id: 5, layout: "compact", note: " " } },
                { type: "productGrid", attrs: { source: "manual", product_ids: [3, 4], collection_id: 9, columns: 4 } },
                {
                    type: "productGrid",
                    attrs: { source: "collection", product_ids: [3], collection_id: 9, limit: 6, title: "ت" },
                },
            ),
        );
        expect(postDocument(editor).content).toEqual([
            { type: "embed", attrs: { provider: "youtube", id: YT, start: 90 } },
            { type: "embed", attrs: { provider: "aparat", id: "AbC12", caption: "زیرنویس" } },
            {
                type: "gallery",
                attrs: {
                    items: [
                        { media_id: 1, alt: "a" },
                        { media_id: 2, alt: "", caption: "c" },
                    ],
                    layout: "carousel",
                },
            },
            { type: "productCard", attrs: { product_id: 5, layout: "compact" } },
            { type: "productGrid", attrs: { source: "manual", product_ids: [3, 4], columns: 4 } },
            { type: "productGrid", attrs: { source: "collection", collection_id: 9, limit: 6, columns: 3, title: "ت" } },
        ]);
    });

    it("stores a caption typed over several lines as one line", () => {
        const stored = stripEditorOnly({
            type: "doc",
            content: [{ type: "image", attrs: { media_id: 3, alt: "a", caption: "one\ntwo", size: "full", align: "center" } }],
        });
        expect(stored.content[0]).toMatchObject({ attrs: { caption: "one two" } });
    });

    it("leaves blocks that are not complete yet out of the stored post", () => {
        const stored = stripEditorOnly({
            type: "doc",
            content: [
                { type: "embed", attrs: { provider: "youtube", id: "short" } },
                { type: "gallery", attrs: { items: [{ media_id: 1, alt: "a" }], layout: "grid", columns: 3 } },
                { type: "productCard", attrs: { product_id: null } },
                { type: "productGrid", attrs: { source: "manual", product_ids: [1] } },
                { type: "productGrid", attrs: { source: "collection", product_ids: [1, 2], collection_id: null } },
                paragraph("متن"),
            ],
        });
        expect(stored.content).toEqual([paragraph("متن")]);
    });

    it("keeps every block through a copy and paste inside the editor", () => {
        const source = testEditor(
            doc(
                { type: "embed", attrs: { provider: "youtube", id: YT, start: 30, caption: "ک" } },
                {
                    type: "gallery",
                    attrs: {
                        items: [
                            { media_id: 1, alt: "a", caption: "x" },
                            { media_id: 2, alt: "b" },
                        ],
                        layout: "grid",
                        columns: 2,
                    },
                },
                { type: "productCard", attrs: { product_id: 5, layout: "compact", note: "n" } },
                { type: "productGrid", attrs: { source: "collection", collection_id: 9, limit: 2, columns: 2, title: "t" } },
            ),
        );
        const copy = testEditor(doc(paragraph()));
        copy.commands.setContent(source.getHTML());
        /** The pasted copy also gets the empty line the editor keeps after a last block that is an atom. */
        expect(postDocument(copy).content.slice(0, 4)).toEqual(postDocument(source).content);
    });
});

describe("inserting shop blocks", () => {
    it("inserts, replaces and turns a video back into its link", () => {
        const editor = testEditor(doc(paragraph("الف"), paragraph()));
        editor.commands.setTextSelection(6);
        expect(insertEmbed(editor, { provider: "youtube", id: YT, start: 10 })).toBe(true);
        expect(postDocument(editor).content[1]).toEqual({ type: "embed", attrs: { provider: "youtube", id: YT, start: 10 } });
        const pos = editor.state.doc.child(0).nodeSize;
        editor.commands.command(({ tr }) => {
            tr.setNodeAttribute(pos, "caption", "زیرنویس");
            return true;
        });
        expect(replaceEmbed(editor, pos, { provider: "aparat", id: "AbC12" })).toBe(true);
        expect(postDocument(editor).content[1]).toEqual({
            type: "embed",
            attrs: { provider: "aparat", id: "AbC12", caption: "زیرنویس" },
        });
        expect(embedToLink(editor, pos, "https://www.aparat.com/v/AbC12")).toBe(true);
        expect(postDocument(editor).content[1]).toEqual({
            type: "paragraph",
            content: [
                {
                    type: "text",
                    text: "https://www.aparat.com/v/AbC12",
                    marks: [{ type: "link", attrs: { link: { v: 1, kind: "url", href: "https://www.aparat.com/v/AbC12" } } }],
                },
            ],
        });
        expect(embedToLink(editor, pos, "x")).toBe(false);
    });

    it("builds a gallery from picks and adds to it", () => {
        const editor = testEditor(doc(paragraph()));
        expect(insertGallery(editor, [{ id: 4, alt: "چهار" }, { id: 5 }])).toBe(true);
        const pos = editor.state.doc.firstChild?.type.name === "gallery" ? 0 : editor.state.doc.child(0).nodeSize;
        expect(addGalleryImages(editor, pos, [{ id: 5 }, { id: 6, caption: "شش" }])).toBe(true);
        expect(addGalleryImages(editor, pos, [{ id: 4 }])).toBe(false);
        const gallery = postDocument(editor).content.find((block) => block.type === "gallery");
        expect(gallery).toEqual({
            type: "gallery",
            attrs: {
                items: [
                    { media_id: 4, alt: "چهار" },
                    { media_id: 5, alt: "" },
                    { media_id: 6, alt: "", caption: "شش" },
                ],
                layout: "grid",
                columns: 3,
            },
        });
        expect(insertGallery(editor, [])).toBe(false);
    });

    it("runs the slash menu's media and shop choices", () => {
        const pickEmbed = vi.fn();
        const pickGallery = vi.fn();
        const actions = { pickImage: vi.fn(), pickEmbed, pickGallery };
        const ids = SLASH_ITEMS.map((item) => item.id);
        expect(ids).toEqual(expect.arrayContaining(["gallery", "embed", "productCard", "productGrid"]));

        const editor = testEditor(doc(paragraph("/")));
        const slash = { active: true, from: 1, query: "" };
        runSlashItem(editor, "embed", slash, actions);
        expect(pickEmbed).toHaveBeenCalledTimes(1);
        expect(postDocument(editor).content).toEqual([{ type: "paragraph" }]);

        editor.commands.insertContent("/");
        runSlashItem(editor, "gallery", slash, actions);
        expect(pickGallery).toHaveBeenCalledTimes(1);

        editor.commands.insertContent("/");
        runSlashItem(editor, "productCard", slash, actions);
        expect(editor.state.doc.firstChild?.type.name).toBe("productCard");

        const grid = testEditor(doc(paragraph("/")));
        runSlashItem(grid, "productGrid", slash, actions);
        expect(grid.state.doc.firstChild?.type.name).toBe("productGrid");
    });

    it("offers the shop blocks at the top level only", () => {
        const editor = testEditor(doc({ type: "bulletList", content: [{ type: "listItem", content: [paragraph("x")] }] }));
        editor.commands.setTextSelection(3);
        const offered = SLASH_ITEMS.filter((item) => slashItemAvailable(item, editor.state)).map((item) => item.id);
        expect(offered).not.toContain("gallery");
        expect(offered).not.toContain("productGrid");
        expect(insertProductCard(testEditor(doc(paragraph())))).toBe(true);
        expect(insertProductGrid(testEditor(doc(paragraph())))).toBe(true);
    });
});

describe("pasting a video address", () => {
    function pasteText(editor: ReturnType<typeof testEditor>, text: string): void {
        const event = Object.assign(new Event("paste"), {
            clipboardData: { getData: (type: string) => (type === "text/plain" ? text : ""), files: [], types: ["text/plain"] },
        }) as unknown as ClipboardEvent;
        editor.view.pasteText(text, event);
    }

    function handlers() {
        const pasted: Array<{ pos: number; url: string }> = [];
        const ref: { current: EmbedPasteHandlers } = { current: { onEmbedPasted: (pos, url) => pasted.push({ pos, url }) } };
        return { ref, pasted };
    }

    it("turns a bare address on an empty top-level line into a video", () => {
        const { ref, pasted } = handlers();
        const editor = testEditor(doc(paragraph("الف"), paragraph()), { embedPaste: ref });
        editor.commands.setTextSelection(6);
        pasteText(editor, ` https://youtu.be/${YT}?t=1m30s `);
        expect(postDocument(editor).content.slice(0, 2)).toEqual([
            paragraph("الف"),
            { type: "embed", attrs: { provider: "youtube", id: YT, start: 90 } },
        ]);
        expect(pasted).toEqual([{ pos: 5, url: `https://youtu.be/${YT}?t=1m30s` }]);
    });

    it("pastes as text anywhere else", () => {
        const { ref, pasted } = handlers();
        const editor = testEditor(doc(paragraph("الف")), { embedPaste: ref });
        editor.commands.setTextSelection(4);
        pasteText(editor, `https://youtu.be/${YT}`);
        expect(editor.state.doc.firstChild?.type.name).toBe("paragraph");
        expect(editor.state.doc.textContent).toContain("youtu.be");

        const other = testEditor(doc(paragraph()), { embedPaste: ref });
        pasteText(other, "https://vimeo.com/1");
        expect(other.state.doc.firstChild?.type.name).toBe("paragraph");
        expect(pasted).toEqual([]);
    });
});
