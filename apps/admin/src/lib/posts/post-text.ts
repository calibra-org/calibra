import { postLinks, type PostDocument, walkPost } from "@raayti/composer/post";

import { fixTypographyRuns, type TypographyRun } from "./typography";

/**
 * The editor screen's own readings of a stored `PostDocument` for its side panels (the SEO
 * checklist, the outline, the publish warnings). Pure: it walks the JSON, never an editor. The
 * document's shared measures (word count, the automatic excerpt, links, the walk itself) are
 * `@raayti/composer/post`'s, the same the API stores and the storefront shows.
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

/** Every paragraph with text, in reading order (lists, quotes, callouts and table cells included), spaces collapsed. */
export function paragraphTexts(document: PostDocument): string[] {
    const out: string[] = [];
    walkPost(document, (node) => {
        if (node.type !== "paragraph") return;
        const text = squash(textOf(node as AnyNode));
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

/** Whether the body shows a product: a product card, a product grid, or a link to a product. */
export function hasProductRef(document: PostDocument): boolean {
    let found = false;
    walkPost(document, (node) => {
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
    walkPost(document, (node) => {
        if (node.type !== "paragraph" && node.type !== "heading") return;
        const runs = runsOf(node as AnyNode);
        if (runs.length > 0) count += fixTypographyRuns(runs, "full").count;
    });
    return count;
}
