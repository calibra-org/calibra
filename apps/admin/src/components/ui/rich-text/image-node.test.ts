import { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it } from "vitest";

import {
    failUpload,
    findUpload,
    findUploadedImage,
    FigureImage,
    imageFilesOf,
    insertImage,
    insertUploadingImage,
    pendingUploads,
    resolveUpload,
} from "./image-node";
import { sanitizeRichText } from "./sanitize";

const editors: Editor[] = [];

function editor(content = "<p>متن</p>"): Editor {
    const instance = new Editor({ extensions: [StarterKit, FigureImage], content });
    editors.push(instance);
    return instance;
}

afterEach(() => {
    while (editors.length > 0) editors.pop()?.destroy();
});

const STORED = { url: "https://media.test/t/1/a.webp", width: 1200, height: 800 };

describe("image node: parse and render", () => {
    it("round-trips a figure with size, alignment and caption", () => {
        const html =
            '<figure data-size="small" data-align="end"><img src="https://media.test/a.webp" alt="لامپ" width="600" height="400"><figcaption>زیرنویس</figcaption></figure>';
        expect(sanitizeRichText(editor(html).getHTML())).toBe(html);
    });

    it("reads a bare imported <img> as a full-width centred figure", () => {
        expect(
            sanitizeRichText(
                editor('<p>a</p><figure><img src="https://media.test/b.webp" alt="b" loading="lazy"></figure>').getHTML(),
            ),
        ).toBe('<p>a</p><figure data-size="full" data-align="center"><img src="https://media.test/b.webp" alt="b"></figure>');
    });
});

describe("image node: inserting from the library", () => {
    it("inserts the stored URL with its dimensions and the dialog's attributes", () => {
        const instance = editor();
        expect(insertImage(instance, STORED, { alt: "شرح", size: "medium", align: "start", caption: "" })).toBe(true);
        expect(sanitizeRichText(instance.getHTML())).toContain(
            '<figure data-size="medium" data-align="start"><img src="https://media.test/t/1/a.webp" alt="شرح" width="1200" height="800"></figure>',
        );
    });

    it("refuses a source the sanitizer would drop", () => {
        const instance = editor();
        expect(insertImage(instance, { url: "data:image/png;base64,AA", width: 1, height: 1 })).toBe(false);
        expect(instance.getHTML()).not.toContain("<img");
    });
});

describe("image node: upload state", () => {
    it("shows a placeholder that never reaches the saved HTML, then swaps in the stored image", () => {
        const instance = editor();
        insertUploadingImage(instance, "u1", "blob:https://admin.test/123");
        expect(pendingUploads(instance.state.doc)).toBe(1);
        expect(findUpload(instance.state.doc, "u1")?.node.attrs.src).toBe("blob:https://admin.test/123");
        expect(sanitizeRichText(instance.getHTML())).toBe("<p>متن</p>");

        expect(resolveUpload(instance, "u1", STORED, "از کتابخانه")).toBe(true);
        expect(pendingUploads(instance.state.doc)).toBe(0);
        expect(sanitizeRichText(instance.getHTML())).toContain(
            '<img src="https://media.test/t/1/a.webp" alt="از کتابخانه" width="1200" height="800">',
        );
    });

    it("keeps an alt the merchant typed while the file was uploading", () => {
        const instance = editor();
        insertUploadingImage(instance, "u2", "blob:x");
        const found = findUpload(instance.state.doc, "u2")!;
        instance.view.dispatch(instance.state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, alt: "دستی" }));
        resolveUpload(instance, "u2", STORED, "خودکار");
        expect(instance.getHTML()).toContain('alt="دستی"');
    });

    it("finds an upload's image before and after it lands (the alt dialog's target), never in the HTML", () => {
        const instance = editor();
        insertUploadingImage(instance, "u5", "blob:x");
        expect(findUploadedImage(instance.state.doc, "u5")?.node.attrs.src).toBe("blob:x");
        resolveUpload(instance, "u5", STORED);
        expect(findUploadedImage(instance.state.doc, "u5")?.node.attrs.src).toBe(STORED.url);
        expect(findUpload(instance.state.doc, "u5")).toBeNull();
        expect(instance.getHTML()).not.toContain("u5");
    });

    it("undo after an upload removes the image instead of bringing back the preview", () => {
        const instance = editor();
        insertUploadingImage(instance, "u3", "blob:x");
        resolveUpload(instance, "u3", STORED);
        instance.commands.undo();
        expect(instance.getHTML()).not.toContain("<img");
        expect(instance.getHTML()).not.toContain("blob:");
    });

    it("removes the placeholder of a failed upload, and reports a placeholder already gone", () => {
        const instance = editor();
        insertUploadingImage(instance, "u4", "blob:x");
        expect(failUpload(instance, "u4")).toBe(true);
        expect(pendingUploads(instance.state.doc)).toBe(0);
        expect(failUpload(instance, "u4")).toBe(false);
        expect(resolveUpload(instance, "u4", STORED)).toBe(false);
    });

    it("tracks several uploads at once, each by its own id", () => {
        const instance = editor();
        insertUploadingImage(instance, "a", "blob:a");
        insertUploadingImage(instance, "b", "blob:b");
        expect(pendingUploads(instance.state.doc)).toBe(2);
        resolveUpload(instance, "b", { ...STORED, url: "https://media.test/b.webp" });
        expect(pendingUploads(instance.state.doc)).toBe(1);
        expect(findUpload(instance.state.doc, "a")).not.toBeNull();
    });

    it("takes only image files out of a drop", () => {
        const files = [new File(["x"], "a.png", { type: "image/png" }), new File(["x"], "b.pdf", { type: "application/pdf" })];
        expect(imageFilesOf(files).map((file) => file.name)).toEqual(["a.png"]);
        expect(imageFilesOf(null)).toEqual([]);
    });
});
