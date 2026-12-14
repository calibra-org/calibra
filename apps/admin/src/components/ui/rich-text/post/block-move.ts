import { POST_DEFAULTS } from "@raayti/composer/post";
import type { Node as PmNode } from "@tiptap/pm/model";
import { type Command, NodeSelection, Selection, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";

/** A block that sits directly in the document (what the block handle, the gutter and the moves act on). */
export interface TopBlock {
    /** Where the block starts (before its opening token). */
    pos: number;
    node: PmNode;
    /** Its index among the document's children. */
    index: number;
}

/** The top-level block holding `pos` (a position past the last block reads as the last block). */
export function topBlockAt(doc: PmNode, pos: number): TopBlock | null {
    if (doc.childCount === 0) return null;
    const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
    const index = Math.min($pos.index(0), doc.childCount - 1);
    return { pos: $pos.posAtIndex(index, 0), node: doc.child(index), index };
}

/** A caret or node selection near `pos` in `tr`'s document: on the atom itself, else in its first text. */
function selectBlock(tr: Transaction, pos: number): void {
    const node = tr.doc.nodeAt(pos);
    if (node !== null && node.isAtom && NodeSelection.isSelectable(node)) {
        tr.setSelection(NodeSelection.create(tr.doc, pos));
        return;
    }
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos + 1, tr.doc.content.size))));
}

/**
 * Moves the top-level block at `at` (default: the selection's) one place up or down by swapping it
 * with its sibling (`Alt+Shift+↑/↓`, the block menu). A selection inside the moved block moves with
 * it; otherwise the moved block takes the selection. `false` at the document's edge.
 */
export function moveBlock(direction: "up" | "down", at?: number): Command {
    return (state, dispatch) => {
        const block = topBlockAt(state.doc, at ?? state.selection.from);
        if (block === null) return false;
        const otherIndex = direction === "up" ? block.index - 1 : block.index + 1;
        if (otherIndex < 0 || otherIndex >= state.doc.childCount) return false;
        if (dispatch === undefined) return true;
        const other = state.doc.child(otherIndex);
        const start = direction === "up" ? block.pos - other.nodeSize : block.pos;
        const end = start + other.nodeSize + block.node.nodeSize;
        const tr = state.tr.replaceWith(start, end, direction === "up" ? [block.node, other] : [other, block.node]);
        const shift = direction === "up" ? -other.nodeSize : other.nodeSize;
        const { selection } = state;
        const inside = selection.from >= block.pos && selection.to <= block.pos + block.node.nodeSize;
        if (inside && selection instanceof NodeSelection) {
            tr.setSelection(NodeSelection.create(tr.doc, selection.from + shift));
        } else if (inside && selection instanceof TextSelection) {
            tr.setSelection(TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift));
        } else {
            selectBlock(tr, block.pos + shift);
        }
        dispatch(tr.scrollIntoView());
        return true;
    };
}

/** Inserts a copy of the top-level block at `at` right after it and selects the copy. The table of contents (one per post) has no copy. */
export function duplicateBlock(at?: number): Command {
    return (state, dispatch) => {
        const block = topBlockAt(state.doc, at ?? state.selection.from);
        if (block === null || block.node.type.name === "tocMarker") return false;
        if (dispatch === undefined) return true;
        const after = block.pos + block.node.nodeSize;
        const tr = state.tr.insert(after, block.node.copy(block.node.content));
        selectBlock(tr, after);
        dispatch(tr.scrollIntoView());
        return true;
    };
}

/** Removes the top-level block at `at`; the last block left becomes an empty paragraph instead (a document is never empty). */
export function deleteBlock(at?: number): Command {
    return (state, dispatch) => {
        const block = topBlockAt(state.doc, at ?? state.selection.from);
        if (block === null) return false;
        if (dispatch === undefined) return true;
        const end = block.pos + block.node.nodeSize;
        const tr =
            state.doc.childCount === 1
                ? state.tr.replaceWith(block.pos, end, state.schema.nodes.paragraph!.create())
                : state.tr.delete(block.pos, end);
        tr.setSelection(Selection.near(tr.doc.resolve(Math.min(block.pos, tr.doc.content.size))));
        dispatch(tr.scrollIntoView());
        return true;
    };
}

/** What the block menu's «تبدیل به» offers. */
export const TURN_INTO_TARGETS = [
    "paragraph",
    "h2",
    "h3",
    "h4",
    "bulletList",
    "orderedList",
    "blockquote",
    "codeBlock",
    "callout",
] as const;
export type TurnIntoTarget = (typeof TURN_INTO_TARGETS)[number];

/** The block's own kind in {@link TURN_INTO_TARGETS} terms (`null`: an atom or a table, which turn into nothing). */
export function blockKind(node: PmNode): TurnIntoTarget | null {
    switch (node.type.name) {
        case "heading":
            return `h${node.attrs.level as 2 | 3 | 4}`;
        case "paragraph":
        case "bulletList":
        case "orderedList":
        case "blockquote":
        case "codeBlock":
        case "callout":
            return node.type.name;
        default:
            return null;
    }
}

/** The kinds a block can become: every other text kind for text and wrapping blocks, none for atoms and tables. */
export function turnIntoTargets(node: PmNode): TurnIntoTarget[] {
    const own = blockKind(node);
    return own === null ? [] : TURN_INTO_TARGETS.filter((target) => target !== own);
}

/**
 * Turns the top-level block at `pos` into `target`: its text is unwrapped to paragraphs first (out
 * of a list, a quote or a callout), then set or wrapped as the target. Several paragraphs that
 * become a heading or a code block each become one.
 */
export function turnInto(editor: Editor, target: TurnIntoTarget, pos: number): boolean {
    const block = topBlockAt(editor.state.doc, pos);
    if (block === null || !turnIntoTargets(block.node).includes(target)) return false;
    const { doc } = editor.state;
    const from = Selection.near(doc.resolve(block.pos + 1)).from;
    const to = Selection.near(doc.resolve(block.pos + block.node.nodeSize - 1), -1).to;
    const chain = editor.chain().focus().setTextSelection({ from, to }).clearNodes();
    switch (target) {
        case "paragraph":
            return chain.run();
        case "h2":
        case "h3":
        case "h4":
            return chain.setNode("heading", { level: Number(target.slice(1)) }).run();
        case "bulletList":
            return chain.toggleBulletList().run();
        case "orderedList":
            return chain.toggleOrderedList().run();
        case "blockquote":
            return chain.wrapIn("blockquote").run();
        case "codeBlock":
            return chain.setNode("codeBlock").run();
        case "callout":
            return chain.wrapIn("callout", { tone: POST_DEFAULTS.calloutTone }).run();
    }
}
