import type { PostDocument } from "#/components/ui/rich-text/post/post-model";

/**
 * The publish dialog's pre-flight list (blog spec §5.3): what a post is missing before it goes
 * live. Every item is a warning, never a block; the API refuses only an empty body or a missing
 * Persian title. Pure (no tiptap; the post model module holds only types and constants).
 */

export type PublishWarningCode =
    | "noCover"
    | "shortExcerpt"
    | "imagesWithoutAlt"
    | "noCategory"
    | "noSeoDescription"
    | "headingOrder";

export interface PublishWarning {
    code: PublishWarningCode;
    /** How many (images without alt text, headings out of order), when it is a count. */
    count?: number;
}

export interface PublishWarningInput {
    /** The body as the editor holds it, in the stored shape. */
    document: PostDocument;
    coverMediaId: number | null;
    /** The excerpt in the main language (`""` = generated from the body). */
    excerpt: string;
    categoryIds: readonly number[];
    /** The SEO description in the main language. */
    seoDescription: string;
}

/** A generated excerpt shorter than this reads as a stub in a listing or a search result. */
export const AUTO_EXCERPT_MIN_CHARS = 80;

interface AnyNode {
    type?: unknown;
    text?: unknown;
    attrs?: Record<string, unknown>;
    content?: unknown;
}

function children(node: AnyNode): AnyNode[] {
    return Array.isArray(node.content) ? (node.content as AnyNode[]) : [];
}

function textOf(node: AnyNode): string {
    if (node.type === "text" && typeof node.text === "string") return node.text;
    return children(node)
        .map(textOf)
        .join(node.type === "paragraph" || node.type === "heading" ? "" : " ");
}

/** The body's readable text in paragraphs, the source of the generated excerpt. */
function paragraphText(document: PostDocument): string {
    const parts: string[] = [];
    const visit = (node: AnyNode) => {
        if (node.type === "paragraph") {
            const text = textOf(node).trim();
            if (text !== "") parts.push(text);
            return;
        }
        if (node.type === "codeBlock" || node.type === "table") return;
        for (const child of children(node)) visit(child);
    };
    visit(document as AnyNode);
    return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** Images and gallery pictures whose alt text is empty. */
export function imagesWithoutAlt(document: PostDocument): number {
    let count = 0;
    const visit = (node: AnyNode) => {
        if (node.type === "image" && String(node.attrs?.alt ?? "").trim() === "") count += 1;
        if (node.type === "gallery" && Array.isArray(node.attrs?.items)) {
            for (const item of node.attrs.items as Array<{ alt?: unknown }>) {
                if (String(item?.alt ?? "").trim() === "") count += 1;
            }
        }
        for (const child of children(node)) visit(child);
    };
    visit(document as AnyNode);
    return count;
}

/**
 * Headings that skip a level on the way down (an H4 straight after an H2, an H3 before any H2).
 * The post title is the page's H1, so the body starts at H2.
 */
export function headingOrderIssues(document: PostDocument): number {
    let previous = 1;
    let issues = 0;
    for (const block of document.content as AnyNode[]) {
        if (block.type !== "heading") continue;
        const level = Number(block.attrs?.level ?? 2);
        if (level > previous + 1) issues += 1;
        previous = level;
    }
    return issues;
}

export function publishWarnings(input: PublishWarningInput): PublishWarning[] {
    const out: PublishWarning[] = [];
    if (input.coverMediaId === null) out.push({ code: "noCover" });
    if (input.excerpt.trim() === "" && paragraphText(input.document).length < AUTO_EXCERPT_MIN_CHARS) {
        out.push({ code: "shortExcerpt" });
    }
    const missingAlt = imagesWithoutAlt(input.document);
    if (missingAlt > 0) out.push({ code: "imagesWithoutAlt", count: missingAlt });
    if (input.categoryIds.length === 0) out.push({ code: "noCategory" });
    if (input.seoDescription.trim() === "") out.push({ code: "noSeoDescription" });
    const headings = headingOrderIssues(input.document);
    if (headings > 0) out.push({ code: "headingOrder", count: headings });
    return out;
}
