import Image from "@tiptap/extension-image";
import type { Node as PmNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";

import {
    DEFAULT_IMAGE_ALIGN,
    DEFAULT_IMAGE_SIZE,
    type ImageAlign,
    type ImageSize,
    isAllowedImageSrc,
    isImageAlign,
    isImageSize,
    parseDimension,
} from "./model";

/** The image node's attributes. `uploadId` lives only in the editor (never in the HTML). */
export interface ImageAttrs {
    src: string | null;
    alt: string | null;
    width: number | null;
    height: number | null;
    size: ImageSize;
    align: ImageAlign;
    caption: string;
    /** Set while the file is uploading: `src` is then a local `blob:` preview. */
    uploadId: string | null;
    /** The upload this image came from, kept after it lands, so a dialog opened for it finds it again. */
    fileId: string | null;
}

/** The `<img>` of a parsed element: itself, or the one inside a `<figure>`. */
function imgOf(element: HTMLElement): HTMLImageElement | null {
    if (element.tagName === "IMG") return element as HTMLImageElement;
    return element.querySelector("img");
}

/**
 * A block image stored as `<figure data-size data-align><img …><figcaption>…</figcaption></figure>`
 * (see `model.ts`), built on `@tiptap/extension-image`. A bare `<img>` (an imported description, an
 * older save) parses too, as a full-width centred image. An atom: the caption is an attribute edited
 * in the image dialog, so the node never holds a text cursor of its own.
 */
export const FigureImage = Image.extend({
    name: "image",
    inline: false,
    group: "block",
    atom: true,
    draggable: true,
    selectable: true,

    addOptions() {
        return { ...this.parent!(), inline: false, allowBase64: false, resize: false as const };
    },

    addAttributes() {
        return {
            src: { default: null, parseHTML: (element) => imgOf(element)?.getAttribute("src") ?? null },
            alt: { default: null, parseHTML: (element) => imgOf(element)?.getAttribute("alt")?.trim() || null },
            width: { default: null, parseHTML: (element) => parseDimension(imgOf(element)?.getAttribute("width")) },
            height: { default: null, parseHTML: (element) => parseDimension(imgOf(element)?.getAttribute("height")) },
            size: {
                default: DEFAULT_IMAGE_SIZE,
                parseHTML: (element) => {
                    const value = element.getAttribute("data-size");
                    return isImageSize(value) ? value : DEFAULT_IMAGE_SIZE;
                },
            },
            align: {
                default: DEFAULT_IMAGE_ALIGN,
                parseHTML: (element) => {
                    const value = element.getAttribute("data-align");
                    return isImageAlign(value) ? value : DEFAULT_IMAGE_ALIGN;
                },
            },
            caption: {
                default: "",
                parseHTML: (element) => element.querySelector("figcaption")?.textContent?.trim() ?? "",
            },
            uploadId: { default: null, rendered: false, parseHTML: () => null },
            fileId: { default: null, rendered: false, parseHTML: () => null },
        };
    },

    parseHTML() {
        return [
            { tag: "figure", getAttrs: (element) => (imgOf(element as HTMLElement) === null ? false : null) },
            { tag: "img[src]" },
        ];
    },

    renderHTML({ node }) {
        const attrs = node.attrs as ImageAttrs;
        const img: Record<string, string> = {};
        if (attrs.src !== null) img.src = attrs.src;
        img.alt = attrs.alt ?? "";
        if (attrs.width !== null) img.width = String(attrs.width);
        if (attrs.height !== null) img.height = String(attrs.height);
        const figure = { "data-size": attrs.size, "data-align": attrs.align };
        return attrs.caption.trim() === ""
            ? ["figure", figure, ["img", img]]
            : ["figure", figure, ["img", img], ["figcaption", {}, attrs.caption.trim()]];
    },
});

/** A media-library row, as far as the editor cares. */
export interface ImageSource {
    url: string;
    width: number | null;
    height: number | null;
    /**
     * The library row's id. A preset whose image stores it (the post's `media_id`) keeps it; the
     * description's image has no such attribute, and ProseMirror drops attributes a node lacks.
     */
    id?: number;
}

/** The `media_id` a source sets on an image node that has the attribute. */
function mediaIdAttr(source: ImageSource): { media_id?: number } {
    return source.id === undefined ? {} : { media_id: source.id };
}

/** Inserts a finished image (picked from the library) at the selection, and selects it. */
export function insertImage(editor: Editor, source: ImageSource, attrs: Partial<ImageAttrs> = {}): boolean {
    if (!isAllowedImageSrc(source.url)) return false;
    return editor
        .chain()
        .focus()
        .insertContent({
            type: "image",
            attrs: {
                ...attrs,
                ...mediaIdAttr(source),
                src: source.url,
                width: source.width,
                height: source.height,
                uploadId: null,
            },
        })
        .run();
}

/**
 * Inserts the placeholder for a file that is uploading: the local preview (`blob:` URL) with an
 * `uploadId`. The sanitizer never lets a `blob:` source out, so a save mid-upload stores nothing
 * for it rather than a broken image. `at` is a document position (a drop point); the selection
 * otherwise.
 */
export function insertUploadingImage(editor: Editor, uploadId: string, previewUrl: string, at?: number): boolean {
    const content = { type: "image", attrs: { src: previewUrl, uploadId, fileId: uploadId } };
    const chain = editor.chain();
    return (at === undefined ? chain.focus().insertContent(content) : chain.insertContentAt(at, content)).run();
}

/** Where the placeholder of `uploadId` sits now (positions shift while the merchant keeps typing). */
export function findUpload(doc: PmNode, uploadId: string): { pos: number; node: PmNode } | null {
    return findImage(doc, "uploadId", uploadId);
}

/** The image that came from upload `fileId`, still uploading or landed. */
export function findUploadedImage(doc: PmNode, fileId: string): { pos: number; node: PmNode } | null {
    return findImage(doc, "fileId", fileId);
}

function findImage(doc: PmNode, attr: "uploadId" | "fileId", id: string): { pos: number; node: PmNode } | null {
    let found: { pos: number; node: PmNode } | null = null;
    doc.descendants((node, pos) => {
        if (found !== null) return false;
        if (node.type.name === "image" && node.attrs[attr] === id) {
            found = { pos, node };
            return false;
        }
        return true;
    });
    return found;
}

/**
 * Swaps a finished upload's placeholder for the stored image. Kept out of the undo history: undo
 * goes back past the insert, never back to the local preview. `false` when the placeholder is gone
 * (the merchant deleted it meanwhile); the file still landed in the media library.
 */
export function resolveUpload(editor: Editor, uploadId: string, source: ImageSource, alt?: string | null): boolean {
    const found = findUpload(editor.state.doc, uploadId);
    if (found === null || !isAllowedImageSrc(source.url)) return false;
    const tr = editor.state.tr.setNodeMarkup(found.pos, undefined, {
        ...found.node.attrs,
        ...mediaIdAttr(source),
        src: source.url,
        width: source.width,
        height: source.height,
        alt: found.node.attrs.alt ?? alt ?? null,
        uploadId: null,
    });
    tr.setMeta("addToHistory", false);
    editor.view.dispatch(tr);
    return true;
}

/** Removes a failed upload's placeholder (also out of the history). */
export function failUpload(editor: Editor, uploadId: string): boolean {
    const found = findUpload(editor.state.doc, uploadId);
    if (found === null) return false;
    const tr = editor.state.tr.delete(found.pos, found.pos + found.node.nodeSize);
    tr.setMeta("addToHistory", false);
    editor.view.dispatch(tr);
    return true;
}

/** How many uploads are still running in the document. */
export function pendingUploads(doc: PmNode): number {
    let count = 0;
    doc.descendants((node) => {
        if (node.type.name === "image" && node.attrs.uploadId !== null) count += 1;
        return node.type.name !== "image";
    });
    return count;
}

/** Image files out of a drop or paste (`image/*` only; anything else is left to the browser). */
export function imageFilesOf(list: FileList | readonly File[] | null | undefined): File[] {
    if (!list) return [];
    return Array.from(list).filter((file) => file.type.startsWith("image/"));
}
