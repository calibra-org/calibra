import type { Node as PmNode } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { Extension } from "@tiptap/react";

import { topBlockAt } from "./block-move";

export const focusDimKey = new PluginKey<boolean>("raaytiFocusDim");

/** The class every top-level block but the one being written gets while focus mode is on. */
export const DIMMED_CLASS = "is-dimmed";

/** Node decorations dimming every top-level block except the one holding `pos`. */
export function dimmedBlocks(doc: PmNode, pos: number): DecorationSet {
    const current = topBlockAt(doc, pos)?.pos;
    const decorations: Decoration[] = [];
    doc.forEach((child, offset) => {
        if (offset !== current) decorations.push(Decoration.node(offset, offset + child.nodeSize, { class: DIMMED_CLASS }));
    });
    return DecorationSet.create(doc, decorations);
}

export function isFocusDimmed(state: EditorState): boolean {
    return focusDimKey.getState(state) === true;
}

/** Turns focus mode's dimming on or off. */
export function toggleFocusDim(view: EditorView): void {
    setFocusDim(view, !isFocusDimmed(view.state));
}

/** Sets focus mode's dimming; a no-op when it already is. */
export function setFocusDim(view: EditorView, on: boolean): void {
    if (isFocusDimmed(view.state) !== on) view.dispatch(view.state.tr.setMeta(focusDimKey, on));
}

/**
 * Focus mode («تمرکز», `Mod+Shift+F`): every top-level block except the one with the caret fades,
 * so the paragraph being written stands out. Decorations only; nothing is stored.
 */
export const FocusDim = Extension.create({
    name: "raaytiFocusDim",
    addProseMirrorPlugins() {
        return [
            new Plugin<boolean>({
                key: focusDimKey,
                state: {
                    init: () => false,
                    apply: (tr, value) => {
                        const meta = tr.getMeta(focusDimKey) as boolean | undefined;
                        return meta ?? value;
                    },
                },
                props: {
                    decorations: (state) => (isFocusDimmed(state) ? dimmedBlocks(state.doc, state.selection.from) : null),
                },
            }),
        ];
    },
    addKeyboardShortcuts() {
        return {
            "Mod-Shift-f": () => {
                toggleFocusDim(this.editor.view);
                return true;
            },
        };
    },
});
