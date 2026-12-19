import { headingSkips, postLinks, type PostDocument, postReadingMinutes, postWordCount, walkPost } from "@raayti/composer/post";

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
    const skips = headingSkips(document);
    (document.content as AnyNode[]).forEach((block, position) => {
        if (block.type !== "heading") return;
        const raw = Number(block.attrs?.level ?? 2);
        const level = (raw === 3 || raw === 4 ? raw : 2) as 2 | 3 | 4;
        out.push({ level, text: squash(textOf(block)), block: position, skipped: skips[out.length] ?? false });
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

/** The «پیشرفته» group's numbers for a draft body. */
export interface PostStats {
    words: number;
    readingMinutes: number;
    headings: number;
    /** Links to the shop's own pages, products, categories, … (every structured link kind but a plain URL). */
    internalLinks: number;
    /** Plain URLs. */
    externalLinks: number;
    /** Images and gallery pictures. */
    images: number;
    imagesWithoutAlt: number;
    /** The top-level block of the first image (or gallery) missing its alt text, `null` when none is. */
    firstImageWithoutAlt: number | null;
}

function missingAlt(node: AnyNode): number {
    if (node.type === "image") return String(node.attrs?.alt ?? "").trim() === "" ? 1 : 0;
    if (node.type === "gallery" && Array.isArray(node.attrs?.items)) {
        return (node.attrs.items as Array<{ alt?: unknown }>).filter((item) => String(item?.alt ?? "").trim() === "").length;
    }
    return children(node).reduce((sum, child) => sum + missingAlt(child), 0);
}

function imageCount(node: AnyNode): number {
    if (node.type === "image") return 1;
    if (node.type === "gallery") return Array.isArray(node.attrs?.items) ? node.attrs.items.length : 0;
    return children(node).reduce((sum, child) => sum + imageCount(child), 0);
}

/** Words, reading time, headings, links and images of a draft body (pure, from the stored JSON). */
export function postStats(document: PostDocument, locale: string): PostStats {
    const words = postWordCount(document);
    const links = postLinks(document);
    const blocks = Array.isArray(document.content) ? (document.content as AnyNode[]) : [];
    let firstImageWithoutAlt: number | null = null;
    let images = 0;
    let imagesWithoutAlt = 0;
    blocks.forEach((block, position) => {
        images += imageCount(block);
        const missing = missingAlt(block);
        imagesWithoutAlt += missing;
        if (missing > 0 && firstImageWithoutAlt === null) firstImageWithoutAlt = position;
    });
    return {
        words,
        readingMinutes: words === 0 ? 0 : postReadingMinutes(words, locale),
        headings: outlineHeadings(document).length,
        internalLinks: links.filter((link) => link.kind !== "url").length,
        externalLinks: links.filter((link) => link.kind === "url").length,
        images,
        imagesWithoutAlt,
        firstImageWithoutAlt,
    };
}
