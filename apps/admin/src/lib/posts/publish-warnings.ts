import { type PostDocument, postExcerpt } from "@raayti/composer/post";

import { type AnyNode, children, outlineHeadings } from "./post-text";

/**
 * The publish dialog's pre-flight list (blog spec §5.3): what a post is missing before it goes
 * live. Every item is a warning, never a block; the API refuses only an empty body or a missing
 * Persian title. Pure: it reads the stored JSON, never an editor.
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

/**
 * A generated excerpt shorter than this reads as a stub in a listing or a search result. The
 * generated excerpt is `postExcerpt`, the same the API stores and the inspector shows.
 */
export const AUTO_EXCERPT_MIN_CHARS = 80;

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
    return outlineHeadings(document).filter((heading) => heading.skipped).length;
}

export function publishWarnings(input: PublishWarningInput): PublishWarning[] {
    const out: PublishWarning[] = [];
    if (input.coverMediaId === null) out.push({ code: "noCover" });
    if (input.excerpt.trim() === "" && postExcerpt(input.document).length < AUTO_EXCERPT_MIN_CHARS) {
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
