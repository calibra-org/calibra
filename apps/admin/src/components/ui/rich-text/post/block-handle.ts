import { NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Extension } from "@tiptap/react";

import { topBlockAt } from "./block-move";

/** The top-level block under the pointer (`null`: none), where the gutter shows the «+» and the handle. */
export const blockHandleKey = new PluginKey<number | null>("raaytiBlockHandle");

/** Points the gutter at the block starting at `pos` (or at none). */
export function setHoveredBlock(view: EditorView, pos: number | null): void {
    if (blockHandleKey.getState(view.state) === pos) return;
    view.dispatch(view.state.tr.setMeta(blockHandleKey, { hover: pos }));
}

/**
 * The top-level block at height `clientY`, read through the middle of the text column so the
 * gutter beside the text (in its padding) finds the block too.
 */
export function blockAtHeight(view: EditorView, clientY: number): number | null {
    const box = view.dom.getBoundingClientRect();
    const found = view.posAtCoords({ left: box.left + box.width / 2, top: clientY });
    if (found === null) return null;
    return topBlockAt(view.state.doc, found.inside >= 0 ? found.inside : found.pos)?.pos ?? null;
}

/**
 * Starts dragging the top-level block at `pos` from its handle: the block becomes the selection
 * and ProseMirror's own drop moves it (the drop cursor shows where). The block itself is the drag
 * image.
 */
export function startBlockDrag(view: EditorView, pos: number, event: DragEvent): void {
    const node = view.state.doc.nodeAt(pos);
    if (node === null || event.dataTransfer === null) return;
    const selection = NodeSelection.create(view.state.doc, pos);
    view.dispatch(view.state.tr.setSelection(selection));
    const slice = selection.content();
    const { dom, text } = view.serializeForClipboard(slice);
    event.dataTransfer.clearData();
    event.dataTransfer.setData("text/html", dom.innerHTML);
    event.dataTransfer.setData("text/plain", text);
    event.dataTransfer.effectAllowed = "copyMove";
    const blockDom = view.nodeDOM(pos);
    if (blockDom instanceof HTMLElement) event.dataTransfer.setDragImage(blockDom, 0, 0);
    view.dragging = { slice, move: true };
}

/** Ends a handle drag that no drop took (ProseMirror clears it itself on a drop in the text). */
export function endBlockDrag(view: EditorView): void {
    view.dragging = null;
}

/**
 * Tracks the top-level block under the pointer for the gutter (`block-gutter.tsx`). The position
 * follows edits; a block that goes away clears it. The gutter clears it when the pointer leaves the
 * editor box (the gutter sits outside the text, so the text's own `mouseleave` would be too early).
 */
export const BlockHandle = Extension.create({
    name: "raaytiBlockHandle",
    addProseMirrorPlugins() {
        return [
            new Plugin<number | null>({
                key: blockHandleKey,
                state: {
                    init: () => null,
                    apply(tr, value, _old, state) {
                        const meta = tr.getMeta(blockHandleKey) as { hover: number | null } | undefined;
                        if (meta !== undefined) return meta.hover;
                        if (value === null || !tr.docChanged) return value;
                        const mapped = tr.mapping.mapResult(value, 1);
                        if (mapped.deleted) return null;
                        return topBlockAt(state.doc, mapped.pos)?.pos === mapped.pos ? mapped.pos : null;
                    },
                },
                props: {
                    handleDOMEvents: {
                        mousemove(view, event) {
                            if (!view.editable || view.dragging !== null) return false;
                            setHoveredBlock(view, blockAtHeight(view, event.clientY));
                            return false;
                        },
                    },
                },
            }),
        ];
    },
});
