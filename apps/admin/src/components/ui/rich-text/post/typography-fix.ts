import { closeHistory } from "@tiptap/pm/history";
import { Fragment, type Node as PmNode, type Schema, Slice } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";

import { fixTypographyRuns, type TypographyLevel, type TypographyRun } from "#/lib/posts/typography";

/** Marks whose text the fixer never rewrites: code is code, and a link's text may be an address. */
const LOCKING_MARKS = new Set(["code", "link"]);

function runOf(node: PmNode): TypographyRun {
    if (!node.isText) return { text: "\n", locked: true };
    return { text: node.text ?? "", locked: node.marks.some((mark) => LOCKING_MARKS.has(mark.type.name)) };
}

/**
 * The inline content of a textblock (or a slice's open inline run) with the typography fixed:
 * every text node keeps its marks, a node whose text became empty goes, and neighbours with the
 * same marks merge. `null` when nothing changed.
 */
export function fixInlineContent(
    content: Fragment,
    schema: Schema,
    level: TypographyLevel,
): { content: Fragment; count: number } | null {
    const nodes: PmNode[] = [];
    content.forEach((child) => nodes.push(child));
    const { texts, count } = fixTypographyRuns(nodes.map(runOf), level);
    if (count === 0) return null;
    const out: PmNode[] = [];
    nodes.forEach((node, index) => {
        const next = node.isText ? (texts[index] === "" ? null : schema.text(texts[index]!, node.marks)) : node;
        if (next === null) return;
        const previous = out[out.length - 1];
        if (previous !== undefined && previous.isText && next.isText && previous.sameMarkup(next)) {
            out[out.length - 1] = schema.text((previous.text ?? "") + (next.text ?? ""), next.marks);
            return;
        }
        out.push(next);
    });
    return { content: Fragment.fromArray(out), count };
}

/** Whether a textblock's text is prose the fixer may touch (a code block is not). */
function isProse(node: PmNode): boolean {
    return node.isTextblock && !node.type.spec.code;
}

/** Fixes every prose textblock in `fragment`, recursively; `count` adds up the fixes. */
function fixFragment(fragment: Fragment, schema: Schema, level: TypographyLevel, total: { count: number }): Fragment {
    const first = fragment.firstChild;
    if (first !== null && first.isInline) {
        const fixed = fixInlineContent(fragment, schema, level);
        if (fixed === null) return fragment;
        total.count += fixed.count;
        return fixed.content;
    }
    const out: PmNode[] = [];
    fragment.forEach((node) => {
        if (isProse(node)) {
            const fixed = fixInlineContent(node.content, schema, level);
            if (fixed !== null) total.count += fixed.count;
            out.push(fixed === null ? node : node.copy(fixed.content));
        } else if (node.isTextblock || node.isAtom || node.childCount === 0) {
            out.push(node);
        } else {
            out.push(node.copy(fixFragment(node.content, schema, level, total)));
        }
    });
    return Fragment.fromArray(out);
}

/** A pasted slice with the low-risk rules applied (the paste transform's last step). */
export function fixSliceTypography(slice: Slice, schema: Schema, level: TypographyLevel = "paste"): Slice {
    const total = { count: 0 };
    const content = fixFragment(slice.content, schema, level, total);
    return total.count === 0 ? slice : new Slice(content, slice.openStart, slice.openEnd);
}

/**
 * One transaction that fixes every prose paragraph, heading, list item and cell of the document;
 * text nodes keep their marks, and the history starts a new step there, so undo takes back the fix
 * alone (never the typing just before it). `null` when nothing needs fixing.
 */
export function typographyTransaction(
    tr: Transaction,
    level: TypographyLevel = "full",
): { tr: Transaction; count: number } | null {
    const changes: Array<{ pos: number; size: number; content: Fragment }> = [];
    let count = 0;
    tr.doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        if (!isProse(node)) return false;
        const fixed = fixInlineContent(node.content, tr.doc.type.schema, level);
        if (fixed !== null) {
            changes.push({ pos: pos + 1, size: node.content.size, content: fixed.content });
            count += fixed.count;
        }
        return false;
    });
    if (count === 0) return null;
    for (const change of changes.reverse()) tr.replaceWith(change.pos, change.pos + change.size, change.content);
    return { tr: closeHistory(tr), count };
}

/**
 * Runs the Persian typography fixer over the whole post (the toolbar's «اصلاح نگارش فارسی», and
 * the SEO checklist's «اصلاح»). Returns how many fixes it made (0: nothing changed).
 */
export function fixPostTypography(editor: Editor, level: TypographyLevel = "full"): number {
    const result = typographyTransaction(editor.state.tr, level);
    if (result === null) return 0;
    editor.view.dispatch(result.tr);
    return result.count;
}
