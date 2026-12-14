import type { Editor } from "@tiptap/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { postDocument } from "../presets/post";

import type { PasteHandlers, PasteImportResult } from "./paste";
import { destroyTestEditors, paragraph, testEditor } from "./test-editor";

afterEach(destroyTestEditors);

/** A promise with its settle functions, so a test decides when an import lands. */
function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((ok, fail) => {
        resolve = ok;
        reject = fail;
    });
    return { promise, resolve, reject };
}

function handlers(overrides: Partial<PasteHandlers> = {}) {
    const settled: PasteImportResult[] = [];
    const current: PasteHandlers = {
        importImage: vi.fn(() => Promise.reject(new Error("unreachable"))),
        onImportsSettled: (result) => settled.push(result),
        ...overrides,
    };
    return { ref: { current }, settled };
}

function paste(editor: Editor, html: string): void {
    editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
}

function images(editor: Editor) {
    const found: Array<Record<string, unknown>> = [];
    editor.state.doc.descendants((node) => {
        if (node.type.name === "image") found.push(node.attrs);
        return true;
    });
    return found;
}

async function flush(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("post paste: remote images", () => {
    it("imports a pasted remote image: a placeholder first, then a media_id image in the saved document", async () => {
        const landing = deferred<{ url: string; width: number; height: number; id: number }>();
        const importImage = vi.fn(() => landing.promise);
        const { ref, settled } = handlers({ importImage });
        const editor = testEditor({ type: "doc", content: [paragraph()] } as never, { paste: ref });

        paste(editor, '<p>متن</p><p><img src="https://cdn.test/a.jpg" alt="گوشی"></p>');

        expect(importImage).toHaveBeenCalledWith("https://cdn.test/a.jpg", "گوشی");
        const [placeholder] = images(editor);
        expect(placeholder).toMatchObject({ media_id: null, uploadId: expect.stringMatching(/^import-/) });
        expect(postDocument(editor).content.some((node) => node.type === "image")).toBe(false);

        landing.resolve({ url: "https://media.test/a.webp", width: 800, height: 600, id: 42 });
        await flush();

        expect(images(editor)[0]).toMatchObject({ media_id: 42, uploadId: null, alt: "گوشی" });
        expect(postDocument(editor).content).toContainEqual({
            type: "image",
            attrs: { media_id: 42, alt: "گوشی", size: "full", align: "center" },
        });
        expect(settled).toEqual([{ imported: 1, failed: 0 }]);
    });

    it("drops the images whose import fails and reports the whole paste once", async () => {
        const importImage = vi.fn((url: string) =>
            url.endsWith("ok.jpg")
                ? Promise.resolve({ url: "https://media.test/ok.webp", width: 10, height: 10, id: 7 })
                : Promise.reject(new Error("E_MEDIA_IMPORT_FETCH")),
        );
        const { ref, settled } = handlers({ importImage });
        const editor = testEditor({ type: "doc", content: [paragraph()] } as never, { paste: ref });

        paste(
            editor,
            '<p>الف</p><img src="https://a.test/ok.jpg"><img src="https://a.test/bad1.jpg"><img src="https://a.test/bad2.jpg">',
        );
        await flush();

        expect(images(editor).map((attrs) => attrs.media_id)).toEqual([7]);
        expect(settled).toEqual([{ imported: 1, failed: 2 }]);
    });

    it("makes a web page figure's caption the image's caption", async () => {
        let land: (source: { url: string; width: number; height: number; id: number }) => void = () => undefined;
        const importImage = vi.fn(() => new Promise<never>((resolve) => (land = resolve as never)));
        const { ref } = handlers({ importImage });
        const editor = testEditor({ type: "doc", content: [paragraph()] } as never, { paste: ref });

        paste(
            editor,
            '<p>الف</p><figure class="wp-block-image"><img src="https://a.test/p.jpg" alt="گوشی"><figcaption class="c">نمای  پشت</figcaption></figure>',
        );
        expect(editor.state.doc.textContent).not.toContain("نمای");
        land({ url: "https://media.test/p.webp", width: 10, height: 10, id: 5 });
        await flush();

        expect(postDocument(editor).content).toContainEqual({
            type: "image",
            attrs: { media_id: 5, alt: "گوشی", caption: "نمای پشت", size: "full", align: "center" },
        });
    });

    it("keeps a library image copied inside the editor without importing it", () => {
        const { ref } = handlers();
        const editor = testEditor({ type: "doc", content: [paragraph()] } as never, { paste: ref });

        paste(
            editor,
            '<figure data-size="full" data-align="center" data-media-id="9" data-pm-slice="0 0 []"><img src="https://media.test/9.webp" alt="x"></figure>',
        );

        expect(images(editor)).toEqual([expect.objectContaining({ media_id: 9, uploadId: null })]);
        expect(ref.current.importImage).not.toHaveBeenCalled();
    });
});

describe("post paste: typography and structure", () => {
    it("fixes Arabic letters and digits in Persian text, never inside code or links", () => {
        const editor = testEditor({ type: "doc", content: [paragraph()] } as never);

        paste(editor, '<p>قيمت 120 هزار <code>ي 5</code> <a href="https://a.test/">علي 7</a></p>');

        const [block] = postDocument(editor).content as Array<{ content?: Array<{ text?: string }> }>;
        expect(block?.content?.map((node) => node.text)).toEqual(["قیمت ۱۲۰ هزار ", "ي 5", " ", "علي 7"]);
    });

    it("leaves the editor's own copy as it was", () => {
        const editor = testEditor({ type: "doc", content: [paragraph()] } as never);

        paste(editor, '<p data-pm-slice="1 1 []">علي 12 تومان</p>');

        expect(editor.state.doc.textContent).toBe("علي 12 تومان");
    });

    it("leaves text pasted into a code block alone", () => {
        const editor = testEditor({
            type: "doc",
            content: [{ type: "codeBlock", content: [{ type: "text", text: "x" }] }],
        } as never);
        editor.commands.setTextSelection(2);

        editor.view.pasteText("علي 12", new Event("paste") as ClipboardEvent);

        expect(editor.state.doc.textContent).toBe("xعلي 12");
    });

    it("flattens a list pasted deeper than the post allows", () => {
        const editor = testEditor({ type: "doc", content: [paragraph()] } as never);
        const deep =
            "<ul><li>1<ul><li>2<ul><li>3<ul><li>4<ul><li>5<ul><li>6</li></ul></li></ul></li></ul></li></ul></li></ul></li></ul>";

        paste(editor, deep);

        let depth = 0;
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === "bulletList") {
                const $pos = editor.state.doc.resolve(pos);
                let lists = 1;
                for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === "bulletList") lists += 1;
                depth = Math.max(depth, lists);
            }
            return true;
        });
        expect(depth).toBe(4);
        expect(editor.state.doc.textContent).toBe("123456");
    });
});
