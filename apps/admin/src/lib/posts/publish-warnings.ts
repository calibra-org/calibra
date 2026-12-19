import { type PostDocument, postExcerpt } from "@raayti/composer/post";

import { type ContentLocale, type LocalizedText, readLocalized } from "#/components/localized/content-locale";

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

/**
 * Every readiness check, in the order the sidebar's meter lists them (the publish dialog shows the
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

/** The meta form's fields the readiness checks read (the editor's `PostMetaValues`). */
export interface ReadinessValues {
    cover?: { id?: number } | null;
    excerpt?: LocalizedText;
    seoDescription?: LocalizedText;
    categoryIds?: readonly number[];
}

/**
 * The one input both the sidebar's readiness meter and the publish dialog check, so they always list
 * the same items: the meta form as typed (not as saved) and the body as the editor holds it, in
 * `locale` (the shop's main language: what publishing makes live).
 */
export function readinessInput(values: ReadinessValues, document: PostDocument, locale: ContentLocale): PublishWarningInput {
    return {
        document,
        coverMediaId: values.cover?.id ?? null,
        excerpt: readLocalized(values.excerpt, locale),
        categoryIds: values.categoryIds ?? [],
        seoDescription: readLocalized(values.seoDescription, locale),
    };
}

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
