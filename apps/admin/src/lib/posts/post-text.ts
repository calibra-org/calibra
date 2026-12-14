import type { LinkValue } from "@raayti/links";

import type { PostDocument } from "#/components/ui/rich-text/post/post-model";

import { fixTypographyRuns, type TypographyRun } from "./typography";

/**
 * Plain-text readings of a stored `PostDocument` for the editor screen's side panels (the SEO
 * checklist, the search preview, the outline, the publish warnings). Pure: it walks the JSON, never
 * an editor. Words split on whitespace only, so a zero-width non-joiner keeps «می‌شود» one word, the
 * same rule as `@raayti/composer/post`'s `countWords` and the editor's counter.
 */

export interface AnyNode {
    type?: unknown;
    text?: unknown;
    attrs?: Record<string, unknown>;
    content?: unknown;
    marks?: unknown;
}

export function children(node: AnyNode): AnyNode[] {
    return Array.isArray(node.content) ? (node.content as AnyNode[]) : [];
}

/** A node's text: inline runs joined, blocks separated by a space, a hard break read as a space. */
export function textOf(node: AnyNode): string {
    if (node.type === "text" && typeof node.text === "string") return node.text;
    if (node.type === "hardBreak") return " ";
    return children(node)
        .map(textOf)
        .join(node.type === "paragraph" || node.type === "heading" ? "" : " ");
}

function squash(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

/** Calls `visit` on every node, depth first, in reading order. */
export function walkNodes(document: PostDocument, visit: (node: AnyNode) => void): void {
    const step = (node: AnyNode) => {
        visit(node);
        for (const child of children(node)) step(child);
    };
    step(document as AnyNode);
}

/** Every paragraph with text, in reading order (lists, quotes, callouts and table cells included), spaces collapsed. */
export function paragraphTexts(document: PostDocument): string[] {
    const out: string[] = [];
    walkNodes(document, (node) => {
        if (node.type !== "paragraph") return;
        const text = squash(textOf(node));
        if (text !== "") out.push(text);
    });
    return out;
}

/** The body's readable paragraph text in one line (code blocks and tables left out), the source of the generated excerpt. */
export function paragraphText(document: PostDocument): string {
    const parts: string[] = [];
    const visit = (node: AnyNode) => {
        if (node.type === "paragraph") {
            const text = squash(textOf(node));
            if (text !== "") parts.push(text);
            return;
        }
        if (node.type === "codeBlock" || node.type === "table") return;
        for (const child of children(node)) visit(child);
    };
    visit(document as AnyNode);
    return parts.join(" ");
}

/** Whitespace-separated words (ZWNJ is not whitespace). */
export function countWords(text: string): number {
    const trimmed = text.trim();
    return trimmed === "" ? 0 : trimmed.split(/\s+/u).filter(Boolean).length;
}

/** Words in the paragraphs, headings and code blocks, as the storefront counts them. */
export function postWords(document: PostDocument): number {
    let words = 0;
    walkNodes(document, (node) => {
        if (node.type === "paragraph" || node.type === "heading" || node.type === "codeBlock") words += countWords(textOf(node));
    });
    return words;
}

/** `text` when it fits in `max` characters, else its longest word-boundary prefix plus `…` (the composer's `cutAtWord`). */
export function cutAtWord(text: string, max: number): string {
    const chars = Array.from(text);
    if (chars.length <= max) return text;
    if (max <= 1) return "…";
    const head = chars.slice(0, max - 1).join("");
    const boundary = head.search(/\s\S*$/);
    const cut = boundary > 0 && chars[max - 1] !== " " ? head.slice(0, boundary) : head;
    return `${cut.trimEnd()}…`;
}

/** The automatic excerpt: the first paragraph with text, cut at a word boundary (`postExcerpt` on the server). */
export function autoExcerpt(document: PostDocument, max = 160): string {
    return cutAtWord(paragraphTexts(document)[0] ?? "", max);
}

export interface OutlineHeading {
    level: 2 | 3 | 4;
    text: string;
    /** The heading's position among the top-level blocks (what the editor scrolls to). */
    block: number;
    /** It skips a level on the way down (an H4 straight after an H2), or is an H3/H4 before any H2. */
    skipped: boolean;
}

/** Every top-level heading, with the ones that skip a level marked. The post title is the page's H1. */
export function outlineHeadings(document: PostDocument): OutlineHeading[] {
    const out: OutlineHeading[] = [];
    let previous = 1;
    (document.content as AnyNode[]).forEach((block, position) => {
        if (block.type !== "heading") return;
        const raw = Number(block.attrs?.level ?? 2);
        const level = (raw === 3 || raw === 4 ? raw : 2) as 2 | 3 | 4;
        out.push({ level, text: squash(textOf(block)), block: position, skipped: level > previous + 1 });
        previous = level;
    });
    return out;
}

/** Every stored link: the text links' `link` marks and the buttons'. */
export function postLinks(document: PostDocument): LinkValue[] {
    const out: LinkValue[] = [];
    walkNodes(document, (node) => {
        if (node.type === "button" && node.attrs?.link !== null && typeof node.attrs?.link === "object") {
            out.push(node.attrs.link as LinkValue);
        }
        if (!Array.isArray(node.marks)) return;
        for (const mark of node.marks as AnyNode[]) {
            if (mark.type === "link" && mark.attrs?.link !== null && typeof mark.attrs?.link === "object") {
                out.push(mark.attrs.link as LinkValue);
            }
        }
    });
    return out;
}

/** Whether the body shows a product: a product card, a product grid, or a link to a product. */
export function hasProductRef(document: PostDocument): boolean {
    let found = false;
    walkNodes(document, (node) => {
        if (node.type === "productCard" || node.type === "productGrid") found = true;
    });
    return found || postLinks(document).some((link) => link.kind === "product");
}

const LOCKING_MARKS = new Set(["code", "link"]);

function runsOf(block: AnyNode): TypographyRun[] {
    return children(block).map((node) => {
        if (node.type !== "text") return { text: "\n", locked: true };
        const marks = Array.isArray(node.marks) ? (node.marks as AnyNode[]) : [];
        return { text: String(node.text ?? ""), locked: marks.some((mark) => LOCKING_MARKS.has(String(mark.type))) };
    });
}

/**
 * How many fixes the full Persian typography fixer would make (spacing, the zero-width non-joiner,
 * Persian punctuation and letters), over the same text it rewrites: paragraphs and headings, never a
 * code block, a link's text or inline code.
 */
export function typographyIssues(document: PostDocument): number {
    let count = 0;
    walkNodes(document, (node) => {
        if (node.type !== "paragraph" && node.type !== "heading") return;
        const runs = runsOf(node);
        if (runs.length > 0) count += fixTypographyRuns(runs, "full").count;
    });
    return count;
}
