import { Fragment, type Node as PmNode, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Extension } from "@tiptap/react";

import { failUpload, findUpload, type ImageSource, resolveUpload } from "#/components/ui/rich-text/core/image-node";
import { isEditorCopy } from "#/components/ui/rich-text/core/paste";
import { cleanPostPastedHtml } from "#/lib/posts/paste-html";

import { fixSliceTypography } from "./typography-fix";

/** How one paste's image imports ended. */
export interface PasteImportResult {
    imported: number;
    failed: number;
}

/** What the post's paste reaches outside the editor (read through a ref, like the key handlers). */
export interface PasteHandlers {
    /** Imports a remote image into the media library (`POST media/import`). */
    importImage: (url: string, alt: string | null) => Promise<ImageSource>;
    /** Every import of one paste has settled: one summary for the merchant. */
    onImportsSettled: (result: PasteImportResult) => void;
}

/** Without a host every import fails, so a pasted remote image is dropped (and reported). */
export const NO_PASTE_HANDLERS: { current: PasteHandlers } = {
    current: {
        importImage: () => Promise.reject(new Error("no media import")),
        onImportsSettled: () => undefined,
    },
};

/** At most this many imports run at once per editor (each is a server-side download and re-encode). */
const IMPORT_CONCURRENCY = 3;

/** An absolute `http(s)` image address (what the paste cleaning lets through). */
const REMOTE_SRC = /^https?:\/\//i;

interface PendingImport {
    id: string;
    url: string;
    alt: string | null;
    batch: Batch;
}

interface Batch {
    total: number;
    imported: number;
    failed: number;
}

let importSequence = 0;

/**
 * Marks the images of a pasted slice: one from the media library (`media_id`) stays; a remote one
 * becomes an import placeholder (an `uploadId`, so it shows as uploading, counts in
 * `pendingUploads` and is not saved until it lands); anything else (a `blob:` preview copied
 * mid-upload, a source-less image) goes.
 */
function markImages(fragment: Fragment, found: Array<{ id: string; url: string; alt: string | null }>): Fragment {
    const out: PmNode[] = [];
    fragment.forEach((node) => {
        if (node.type.name === "image") {
            const attrs = node.attrs as {
                media_id: number | null;
                src: string | null;
                alt: string | null;
                uploadId: string | null;
            };
            if (attrs.media_id !== null || attrs.uploadId !== null) {
                out.push(node);
                return;
            }
            if (attrs.src === null || !REMOTE_SRC.test(attrs.src)) return;
            importSequence += 1;
            const id = `import-${Date.now()}-${importSequence}`;
            found.push({ id, url: attrs.src, alt: attrs.alt });
            out.push(node.type.create({ ...attrs, uploadId: id, fileId: id }));
            return;
        }
        out.push(node.isLeaf || node.childCount === 0 ? node : node.copy(markImages(node.content, found)));
    });
    return Fragment.fromArray(out);
}

/**
 * The blog post's paste (§6.6 of the blog spec). HTML from Google Docs, Word or a web page goes
 * through `cleanPostPastedHtml` (structure kept, presentation dropped, remote images kept for
 * import); the parsed slice then gets the low-risk Persian typography rules (`ي` / `ك`, digits in
 * Persian text) unless it is the editor's own copy, a drag inside the editor or a paste into a code
 * block. Each remote image becomes a placeholder that imports through the media library and turns
 * into a `media_id` image when it lands, or is removed when it fails; one paste's imports end in
 * one summary ({@link PasteHandlers.onImportsSettled}).
 */
export function postPaste(handlers: { current: PasteHandlers } = NO_PASTE_HANDLERS) {
    return Extension.create({
        name: "raaytiPostPaste",
        addProseMirrorPlugins() {
            const editor = this.editor;
            /** The HTML being pasted was the editor's own copy (set before the slice is parsed). */
            let ownCopy = false;
            /** Placeholders made by a paste, started once the paste is in the document. */
            let fresh: PendingImport[] = [];
            const queue: PendingImport[] = [];
            let running = 0;

            const settle = (item: PendingImport, ok: boolean) => {
                if (ok) item.batch.imported += 1;
                else item.batch.failed += 1;
                if (item.batch.imported + item.batch.failed === item.batch.total) {
                    handlers.current.onImportsSettled({ imported: item.batch.imported, failed: item.batch.failed });
                }
            };

            const pump = () => {
                while (running < IMPORT_CONCURRENCY && queue.length > 0) {
                    const item = queue.shift()!;
                    running += 1;
                    handlers.current
                        .importImage(item.url, item.alt)
                        .then((source) => {
                            if (!editor.isDestroyed) resolveUpload(editor, item.id, source, item.alt);
                            settle(item, true);
                        })
                        .catch(() => {
                            if (!editor.isDestroyed) failUpload(editor, item.id);
                            settle(item, false);
                        })
                        .finally(() => {
                            running -= 1;
                            pump();
                        });
                }
            };

            return [
                new Plugin({
                    key: new PluginKey("raaytiPostPaste"),
                    props: {
                        transformPastedHTML: (html) => {
                            ownCopy = isEditorCopy(html);
                            return cleanPostPastedHtml(html);
                        },
                        transformPasted: (slice, view) => {
                            const internal = ownCopy || view.dragging !== null;
                            ownCopy = false;
                            if (view.dragging !== null) return slice;
                            const found: Array<{ id: string; url: string; alt: string | null }> = [];
                            let next = new Slice(markImages(slice.content, found), slice.openStart, slice.openEnd);
                            if (found.length > 0) {
                                const batch: Batch = { total: found.length, imported: 0, failed: 0 };
                                fresh.push(...found.map((entry) => ({ ...entry, batch })));
                            }
                            const inCode = view.state.selection.$from.parent.type.spec.code === true;
                            if (!internal && !inCode) next = fixSliceTypography(next, view.state.schema);
                            return next;
                        },
                    },
                    view: () => ({
                        update: (view) => {
                            if (fresh.length === 0) return;
                            const pending = fresh;
                            fresh = [];
                            for (const item of pending) {
                                if (findUpload(view.state.doc, item.id) === null) item.batch.total -= 1;
                                else queue.push(item);
                            }
                            pump();
                        },
                    }),
                }),
            ];
        },
    });
}
