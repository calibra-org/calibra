import type { PostDocument, PostInline } from "./model";

/**
 * The outline of a post: its level-2 and level-3 headings. Anchors are derived from the heading's
 * position among them (`h-{index}`), never stored, the same way rich-text anchors work; level-4
 * headings get no anchor and stay out of the table of contents.
 */

export interface PostHeadingEntry {
    level: 2 | 3;
    text: string;
    /** The heading's position among the document's H2/H3 headings (its anchor is `h-{index}`). */
    index: number;
    /** The heading's position among the document's top-level blocks. */
    block: number;
}

function inlineText(content: readonly PostInline[] | undefined): string {
    return (content ?? []).map((node) => (node.type === "text" ? node.text : " ")).join("");
}

/** Every non-empty H2 and H3, in order. */
export function postHeadings(doc: PostDocument | null | undefined): PostHeadingEntry[] {
    const out: PostHeadingEntry[] = [];
    (doc?.content ?? []).forEach((block, position) => {
        if (block?.type !== "heading") return;
        const level = block.attrs?.level;
        if (level !== 2 && level !== 3) return;
        const text = inlineText(block.content).replace(/\s+/g, " ").trim();
        if (text === "") return;
        out.push({ level, text, index: out.length, block: position });
    });
    return out;
}

/** The anchor of the heading at `index` (`h-{index}`; the renderer adds its own prefix). */
export function postHeadingAnchor(index: number): string {
    return `h-${index}`;
}
