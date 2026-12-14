import { nextFreeSlug, normalizePageSlug, PAGE_ID_PATTERN, PAGE_SLUG_MAX, pageSlugProblem } from "./page-slug";

/**
 * Blog post slugs (`/blog/{slug}`). A post slug is a page slug ({@link normalizePageSlug}: ASCII
 * `a-z0-9` plus an explicit Persian letter list, joined by single `-`, at most 80 characters, at
 * least one letter) that also stays clear of the blog's own path segments: `/blog/page/2`,
 * `/blog/category/…`, `/blog/tag/…`, `/blog/feed.xml` and the preview route share the `/blog/`
 * prefix with posts. Stored decoded; encoded once when a URL is built ({@link postSlugPath}).
 *
 * Category and tag slugs live one segment deeper (`/blog/category/{slug}`) and follow the plain
 * page-slug rules.
 */

/** The path segment every post lives under. */
export const BLOG_SEGMENT = "blog";

/** The segment a blog category's archive lives under (`/blog/category/{slug}`). */
export const BLOG_CATEGORY_SEGMENT = "category";

/** The longest post slug, in characters (the page-slug cap). */
export const POST_SLUG_MAX = PAGE_SLUG_MAX;

/**
 * Segments no post may take: the blog's own routes (`page`, `category`, `tag`, `feed`, the preview
 * route), `author` (kept for the author archive that comes later) and the two words the admin uses
 * as paths. `feed.xml` and `_preview` can never be normalized slugs; they are listed so a reader of
 * this list sees every reserved segment in one place.
 */
export const RESERVED_POST_SLUGS: readonly string[] = [
    "page",
    "category",
    "tag",
    "author",
    "feed",
    "feed.xml",
    "new",
    "index",
    "preview",
    "_preview",
];

/** A post id as it appears in a URL (`/blog/{id}`): a positive integer without leading zeros. */
export const POST_ID_PATTERN = PAGE_ID_PATTERN;

/** The canonical slug of anything a merchant typed or a post title (may return `""`). */
export function normalizePostSlug(input: string): string {
    return normalizePageSlug(input);
}

/** Why a post slug is refused (`null` when it is valid). */
export function postSlugProblem(slug: string): "invalid" | "reserved" | null {
    const problem = pageSlugProblem(slug);
    if (problem !== null) return problem;
    return RESERVED_POST_SLUGS.includes(slug) ? "reserved" : null;
}

/**
 * Whether `slug` is a valid stored post slug: already normalized, 1–80 characters, at least one
 * letter (all-digit paths are the stable id URLs), not a reserved blog segment.
 */
export function isValidPostSlug(slug: string): boolean {
    return postSlugProblem(slug) === null;
}

/** `base` when it is free and allowed, else `base-2`, `base-3`, … (never a reserved segment). */
export function nextFreePostSlug(base: string, taken: ReadonlySet<string> | ((slug: string) => boolean)): string {
    const isTaken = typeof taken === "function" ? taken : (slug: string) => taken.has(slug);
    return nextFreeSlug(base, (slug) => isTaken(slug) || RESERVED_POST_SLUGS.includes(slug));
}

/** The locale-less storefront path of a post slug, encoded once (`/blog/%D8%AF…`). */
export function postSlugPath(slug: string): string {
    return `/${BLOG_SEGMENT}/${encodeURIComponent(slug)}`;
}
