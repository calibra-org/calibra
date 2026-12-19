import type { PostDocument } from "./model";
import { postExcerpt, postWordCount } from "./text";
import { walkPost } from "./walk";

/**
 * A post's publish readiness (blog spec §5.3): what it is missing before it goes live. Every item is
 * a warning, never a block; the API refuses only an empty body or a missing Persian title. Shared
 * by the editor (its readiness meter and the publish dialog) and the API (the posts list's
 * «آمادگی» column), so both always count the same six checks. Pure: it reads the stored JSON.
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
    /** The body, in the stored shape. */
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
 * generated excerpt is {@link postExcerpt}, the same the API stores and the editor shows.
 */
export const AUTO_EXCERPT_MIN_CHARS = 80;

const blank = (value: unknown) => String(value ?? "").trim() === "";

/** Images and gallery pictures whose alt text is empty. */
export function imagesWithoutAlt(document: PostDocument): number {
    let count = 0;
    walkPost(document, (node) => {
        const attrs = (node as { attrs?: Record<string, unknown> }).attrs;
        if (node.type === "image" && blank(attrs?.alt)) count += 1;
        if (node.type === "gallery" && Array.isArray(attrs?.items)) {
            for (const item of attrs.items as Array<{ alt?: unknown } | null>) if (blank(item?.alt)) count += 1;
        }
    });
    return count;
}

/** Each top-level heading's level (H2–H4; anything else reads as H2), in order. */
function headingLevels(document: PostDocument): Array<2 | 3 | 4> {
    const out: Array<2 | 3 | 4> = [];
    for (const block of (document?.content ?? []) as Array<{ type?: unknown; attrs?: { level?: unknown } }>) {
        if (block?.type !== "heading") continue;
        const level = Number(block.attrs?.level ?? 2);
        out.push(level === 3 || level === 4 ? level : 2);
    }
    return out;
}

/**
 * Whether each top-level heading skips a level on the way down (an H4 straight after an H2, an H3
 * before any H2). The post title is the page's H1, so the body starts at H2.
 */
export function headingSkips(document: PostDocument): boolean[] {
    let previous = 1;
    return headingLevels(document).map((level) => {
        const skipped = level > previous + 1;
        previous = level;
        return skipped;
    });
}

/** Headings that skip a level (see {@link headingSkips}). */
export function headingOrderIssues(document: PostDocument): number {
    return headingSkips(document).filter(Boolean).length;
}

/** The failing checks, in the order the publish dialog lists them. */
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

/**
 * Every readiness check, in the order the editor's meter lists them (the publish dialog shows the
 * same failing ones, in the order {@link publishWarnings} finds them).
 */
export const READINESS_CHECKS: readonly PublishWarningCode[] = [
    "noCover",
    "shortExcerpt",
    "noCategory",
    "noSeoDescription",
    "imagesWithoutAlt",
    "headingOrder",
];

export interface Readiness {
    /** How many of the {@link READINESS_CHECKS} pass. */
    passed: number;
    total: number;
    /** One entry per check, in {@link READINESS_CHECKS} order: `null` when it passes. */
    checks: Array<{ code: PublishWarningCode; warning: PublishWarning | null }>;
}

/** The meter's reading of a warning list: which checks pass, in the meter's order. */
export function readiness(warnings: readonly PublishWarning[]): Readiness {
    const byCode = new Map(warnings.map((warning) => [warning.code, warning]));
    const checks = READINESS_CHECKS.map((code) => ({ code, warning: byCode.get(code) ?? null }));
    return { passed: checks.filter((check) => check.warning === null).length, total: checks.length, checks };
}

/** The node types that are content on their own (a body of only empty paragraphs is "empty"). */
const CONTENT_BLOCKS = new Set(["image", "gallery", "embed", "productCard", "productGrid", "table", "codeBlock"]);

/** Whether a body holds anything a reader would see (the API refuses to publish one that does not). */
export function postHasContent(document: PostDocument | null | undefined): boolean {
    if (postWordCount(document) > 0) return true;
    return (document?.content ?? []).some((block) => CONTENT_BLOCKS.has((block as { type?: string })?.type ?? ""));
}

/** What the API refuses to publish: no Persian title, or a body with nothing in it. */
export type PublishBlockerCode = "noTitle" | "emptyBody";

/**
 * The hard stops before publishing or scheduling, in the order the editor lists them: the same two
 * rules the API enforces (`assertPostPublishable`), so the editor can disable the confirm button
 * instead of letting the request fail.
 */
export function publishBlockers(input: { document: PostDocument; title: string }): PublishBlockerCode[] {
    const out: PublishBlockerCode[] = [];
    if (input.title.trim() === "") out.push("noTitle");
    if (!postHasContent(input.document)) out.push("emptyBody");
    return out;
}
