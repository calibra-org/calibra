import { foldSearchText } from "@raayti/links";

import type { PostDocument } from "#/components/ui/rich-text/post/post-model";

import { countWords, hasProductRef, outlineHeadings, paragraphTexts, postLinks, postWords, typographyIssues } from "./post-text";
import { imagesWithoutAlt } from "./publish-warnings";

/**
 * The «سئو» tab's checklist (blog spec §5.3): plain-language checks of a post against common
 * search and readability guidance. Every check is `pass`, `warn` or `info` and none blocks saving or
 * publishing. Pure (no editor import): the screen hands it the stored document and the meta form's
 * values. Keyword matching folds Persian and Arabic letter forms, digits and case the way the link
 * search does, and reads a zero-width non-joiner as a space, so «مي‌شود» finds «می شود».
 */

export type SeoCheckStatus = "pass" | "warn" | "info";

export type SeoCheckId =
    | "keywordSet"
    | "keywordInTitle"
    | "keywordInSlug"
    | "keywordInIntro"
    | "keywordInHeading"
    | "length"
    | "metaDescription"
    | "imageAlt"
    | "internalLink"
    | "productRef"
    | "headingSkipped"
    | "headingH2First"
    | "longParagraphs"
    | "longSentences"
    | "typography";

export interface SeoCheck {
    id: SeoCheckId;
    status: SeoCheckStatus;
    /** The number the message names (words, images, paragraphs, …), when it names one. */
    count?: number;
    /** Why a check warns, when it can warn for more than one reason. */
    reason?: "missing" | "short" | "long";
}

export interface SeoCheckInput {
    document: PostDocument;
    /** The post title, SEO title, slug, description and focus keyword, in the editing language. */
    title: string;
    seoTitle: string;
    slug: string;
    seoDescription: string;
    focusKeyword: string;
}

/** A post shorter than this many words rarely ranks for anything. */
export const MIN_WORDS = 300;
/** The meta description's sweet spot, in characters. */
export const META_DESCRIPTION_MIN = 70;
export const META_DESCRIPTION_MAX = 160;
/** A paragraph longer than this many words is hard to read on a phone. */
export const LONG_PARAGRAPH_WORDS = 150;
/** A sentence longer than this many words is hard to follow. */
export const LONG_SENTENCE_WORDS = 40;

/** The search fold, with a zero-width non-joiner read as a space (the fold alone would glue the words). */
function fold(text: string): string {
    return foldSearchText(text.replace(/\u200c/g, " "));
}

/** `needle` occurs in `haystack` once both are folded (case, letter forms, digits, ZWNJ, spacing). */
export function containsFolded(haystack: string, needle: string): boolean {
    const folded = fold(needle);
    if (folded === "") return false;
    return fold(haystack).includes(folded);
}

/** The keyword in the slug: words are joined by `-` there, so dashes read as spaces. */
export function slugHasKeyword(slug: string, keyword: string): boolean {
    return containsFolded(slug.replace(/[-_]+/g, " "), keyword);
}

/** A text's sentences: split after `.`, `!`, `?`, `؟`, `…` or a line break. */
export function sentencesOf(text: string): string[] {
    return text
        .split(/(?<=[.!?؟…])\s+|\n+/u)
        .map((sentence) => sentence.trim())
        .filter((sentence) => sentence !== "");
}

function keywordChecks(input: SeoCheckInput, paragraphs: readonly string[]): SeoCheck[] {
    const keyword = input.focusKeyword.trim();
    if (keyword === "") return [{ id: "keywordSet", status: "info" }];
    const title = input.seoTitle.trim() !== "" ? `${input.title} ${input.seoTitle}` : input.title;
    const h2s = outlineHeadings(input.document).filter((heading) => heading.level === 2);
    const verdict = (ok: boolean): SeoCheckStatus => (ok ? "pass" : "warn");
    return [
        { id: "keywordInTitle", status: verdict(containsFolded(title, keyword)) },
        { id: "keywordInSlug", status: verdict(slugHasKeyword(input.slug, keyword)) },
        { id: "keywordInIntro", status: verdict(containsFolded(paragraphs[0] ?? "", keyword)) },
        { id: "keywordInHeading", status: verdict(h2s.some((heading) => containsFolded(heading.text, keyword))) },
    ];
}

function metaDescriptionCheck(description: string): SeoCheck {
    const length = Array.from(description.trim()).length;
    if (length === 0) return { id: "metaDescription", status: "warn", reason: "missing" };
    if (length < META_DESCRIPTION_MIN) return { id: "metaDescription", status: "warn", reason: "short", count: length };
    if (length > META_DESCRIPTION_MAX) return { id: "metaDescription", status: "warn", reason: "long", count: length };
    return { id: "metaDescription", status: "pass", count: length };
}

/** A check that passes at zero and warns with the count otherwise. */
function countCheck(id: SeoCheckId, count: number): SeoCheck {
    return count === 0 ? { id, status: "pass" } : { id, status: "warn", count };
}

export function seoChecks(input: SeoCheckInput): SeoCheck[] {
    const { document } = input;
    const paragraphs = paragraphTexts(document);
    const words = postWords(document);
    const headings = outlineHeadings(document);
    let beforeH2 = 0;
    let skipped = 0;
    let previous = 1;
    for (const heading of headings) {
        if (heading.skipped && previous === 1) beforeH2 += 1;
        else if (heading.skipped) skipped += 1;
        previous = heading.level;
    }
    const links = postLinks(document);
    const sentences = paragraphs.flatMap(sentencesOf);
    return [
        ...keywordChecks(input, paragraphs),
        { id: "length", status: words >= MIN_WORDS ? "pass" : "warn", count: words },
        metaDescriptionCheck(input.seoDescription),
        countCheck("imageAlt", imagesWithoutAlt(document)),
        { id: "internalLink", status: links.some((link) => link.kind !== "url") ? "pass" : "warn" },
        { id: "productRef", status: hasProductRef(document) ? "pass" : "info" },
        countCheck("headingH2First", beforeH2),
        countCheck("headingSkipped", skipped),
        countCheck("longParagraphs", paragraphs.filter((text) => countWords(text) > LONG_PARAGRAPH_WORDS).length),
        countCheck("longSentences", sentences.filter((text) => countWords(text) > LONG_SENTENCE_WORDS).length),
        countCheck("typography", typographyIssues(document)),
    ];
}

/** How many checks pass, of those that can (an `info` is advice and never counts against the post). */
export function seoScore(checks: readonly SeoCheck[]): { passed: number; total: number } {
    const scored = checks.filter((check) => check.status !== "info");
    return { passed: scored.filter((check) => check.status === "pass").length, total: scored.length };
}
