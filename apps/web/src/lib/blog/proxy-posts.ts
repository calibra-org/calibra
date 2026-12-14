import { BLOG_SEGMENT, POST_ID_PATTERN, postSlugPath } from "@raayti/links";

import { createIndexCache, jsonBytes, signedIndexHeader } from "#/lib/content-page/proxy-index";
import { canonicalSegment } from "#/lib/content-page/proxy-pages";

/**
 * Blog URL resolution in the proxy (blog spec §7.2), the content pages' rules applied to `/blog`:
 * the bazaar layout streams a loading shell, so a real 301 or 404 must be decided before any render.
 * Every `/blog/...` request is resolved against the shop's signed posts index:
 *
 * - `/blog/{slug}`: the current slug rewrites to the internal `/blog/{id}`; an old slug or a live
 *   post's id answers a `301` to the current slug; anything else is the template's 404.
 * - `/blog/category/{slug}` and `/blog/tag/{slug}` (and their `/page/{n}` forms): the same, with the
 *   category's old slugs; tags keep no history, so only the current slug and the id resolve.
 * - `/blog/page/{n}` (and an archive's `/page/{n}`): `1` answers a `301` to the archive itself, a
 *   number past the archive's last page (from the index's page counts) or in any other spelling
 *   (leading zeros, Persian digits) is a 404, so no cache entry is ever made for a page that cannot
 *   exist.
 * - `/blog/_preview/{id}`: a draft preview, passed to its uncached route (the token is checked there).
 *
 * Only exact, canonically encoded segments match. Pure apart from the in-process index cache below:
 * the proxy builds the responses ({@link resolvePostRequest} returns a decision).
 */

/** One archive (a category or tag) in the index: its id and how many list pages it has (at least 1). */
export interface PostArchive {
    id: number;
    pages: number;
}

/** The posts index as `GET /storefront/posts/index` returns it (live posts only). */
export interface PostIndex {
    /** Current slug → post id. */
    posts: Record<string, number>;
    /** Old slug → post id. */
    redirects: Record<string, number>;
    categories: Record<string, PostArchive>;
    /** Old category slug → category id. */
    category_redirects: Record<string, number>;
    /** Tags with at least one live post. */
    tags: Record<string, PostArchive>;
    /** Pages of the blog index. */
    blog_pages: number;
}

/** What the proxy does with a request. */
export type PostDecision =
    /** Not a blog request, or one that renders as it is (`/blog`, a page of the index in range). */
    | { kind: "pass" }
    /** Render the internal localized path `/{locale}{path}`; `preview` marks the draft preview route. */
    | { kind: "rewrite"; locale: string; path: string; preview: boolean }
    /** `301` to `location` (localized, query dropped). */
    | { kind: "redirect"; location: string }
    /** Render the template's 404 (status 404, kept out of the shared cache). */
    | { kind: "not-found"; locale: string }
    /** The index is unreachable and nothing is cached: `503` with `Retry-After`. */
    | { kind: "unavailable" };

/** The header the proxy signs its posts index request with (the pages index scheme, another body). */
export const POST_INDEX_SIGNATURE_HEADER = "x-raayti-posts-index";

/** What the posts index signature covers for a shop (`ref` is the tenant header's value). */
export function postIndexSignedBody(ref: string): string {
    return `posts-index|${ref}`;
}

/** The posts index signature header for `ref` at `nowSeconds`, or `null` without a secret. */
export function postIndexSignature(
    ref: string,
    nowSeconds: number,
    secret: string | undefined = process.env.STOREFRONT_REVALIDATE_SECRET,
): Promise<string | null> {
    return signedIndexHeader(postIndexSignedBody(ref), nowSeconds, secret);
}

/** The path segments of the blog's own routes. */
export const BLOG_PAGE_SEGMENT = "page";
export const BLOG_CATEGORY_SEGMENT = "category";
export const BLOG_TAG_SEGMENT = "tag";
export const BLOG_PREVIEW_SEGMENT = "_preview";
/**
 * The folder a draft preview renders from (`/blog/preview/[id]`). Not `%5Fpreview`: Next 16 cannot
 * match a URL-encoded folder to its route when it holds a dynamic segment, so the build would ignore
 * `generateStaticParams` there and fail the fallback shell. The public `/blog/preview/{id}` never
 * reaches it: the proxy decides every `/blog/…` path, and that one is a 404.
 */
export const BLOG_PREVIEW_FOLDER = "preview";

/** A list page number as it may appear in a URL: a positive integer without leading zeros, Latin digits. */
const PAGE_NUMBER = /^[1-9]\d{0,5}$/;

/** The locale and the raw (still encoded) segments after `/blog` of a visitor path, or `null` for any other path. */
export function blogSegments(
    pathname: string,
    locales: readonly string[],
    defaultLocale: string,
): { locale: string; parts: string[] } | null {
    const segments = pathname.split("/").filter((part, index) => index > 0);
    if (segments.at(-1) === "") segments.pop();
    const locale = segments[0] !== undefined && locales.includes(segments[0]) ? segments[0] : null;
    const rest = locale === null ? segments : segments.slice(1);
    if (rest[0] !== BLOG_SEGMENT || rest.slice(1).some((part) => part === "")) return null;
    return { locale: locale ?? defaultLocale, parts: rest.slice(1) };
}

/** Whether a path is a blog request at all (the proxy only reads the index for those). */
export function isBlogRequest(pathname: string, locales: readonly string[], defaultLocale: string): boolean {
    return blogSegments(pathname, locales, defaultLocale) !== null;
}

function localized(path: string, locale: string, defaultLocale: string): string {
    return `${locale === defaultLocale ? "" : `/${locale}`}${path}`;
}

/** The locale-less path of a blog archive (`/blog/category/{slug}`), encoded once, with its page when past 1. */
export function archivePath(kind: "category" | "tag", slug: string, page = 1): string {
    const base = `/${BLOG_SEGMENT}/${kind === "category" ? BLOG_CATEGORY_SEGMENT : BLOG_TAG_SEGMENT}/${encodeURIComponent(slug)}`;
    return page > 1 ? `${base}/${BLOG_PAGE_SEGMENT}/${page}` : base;
}

/** The locale-less path of the blog index page `page` (`/blog`, `/blog/page/2`). */
export function blogIndexPath(page = 1): string {
    return page > 1 ? `/${BLOG_SEGMENT}/${BLOG_PAGE_SEGMENT}/${page}` : `/${BLOG_SEGMENT}`;
}

/** Id → current slug per index map, built once per index object. */
const reverseMaps = new WeakMap<object, Map<number, string>>();

function slugOf(map: Record<string, number | PostArchive>, id: number): string | null {
    let reverse = reverseMaps.get(map);
    if (!reverse) {
        reverse = new Map();
        for (const [slug, value] of Object.entries(map)) reverse.set(typeof value === "number" ? value : value.id, slug);
        reverseMaps.set(map, reverse);
    }
    return reverse.get(id) ?? null;
}

/** An own value of an index map (never a prototype key such as `constructor`). */
function own<T>(map: Record<string, T>, key: string): T | undefined {
    return Object.hasOwn(map, key) ? map[key] : undefined;
}

/** The page number of a `page/{n}` tail: `1` without one, `null` for a malformed tail or number. */
function pageOf(tail: string[]): number | null {
    if (tail.length === 0) return 1;
    if (tail.length !== 2 || tail[0] !== BLOG_PAGE_SEGMENT || !PAGE_NUMBER.test(tail[1]!)) return null;
    return Number(tail[1]);
}

type Input = {
    pathname: string;
    locales: readonly string[];
    defaultLocale: string;
    /** `null` when it could not be read: decisions that need it come back `unavailable`. */
    index: PostIndex | null;
};

function resolveArchive(kind: "category" | "tag", raw: string, tail: string[], locale: string, input: Input): PostDecision {
    const value = canonicalSegment(raw);
    const page = pageOf(tail);
    if (value === null || page === null) return { kind: "not-found", locale };
    if (input.index === null) return { kind: "unavailable" };
    const archives = kind === "category" ? input.index.categories : input.index.tags;
    const current = own(archives, value);
    if (current) {
        if (page > current.pages) return { kind: "not-found", locale };
        if (tail.length > 0 && page === 1) {
            return { kind: "redirect", location: localized(archivePath(kind, value), locale, input.defaultLocale) };
        }
        const path = `/${BLOG_SEGMENT}/${kind === "category" ? BLOG_CATEGORY_SEGMENT : BLOG_TAG_SEGMENT}/${current.id}`;
        return {
            kind: "rewrite",
            locale,
            path: page > 1 ? `${path}/${BLOG_PAGE_SEGMENT}/${page}` : path,
            preview: false,
        };
    }
    const redirected = kind === "category" ? own(input.index.category_redirects, value) : undefined;
    const target = redirected ?? (POST_ID_PATTERN.test(value) ? Number(value) : null);
    const slug = target === null ? null : slugOf(archives, target);
    if (slug === null) return { kind: "not-found", locale };
    if (page > own(archives, slug)!.pages) return { kind: "not-found", locale };
    return { kind: "redirect", location: localized(archivePath(kind, slug, page), locale, input.defaultLocale) };
}

function resolvePost(raw: string, locale: string, input: Input): PostDecision {
    const value = canonicalSegment(raw);
    if (value === null) return { kind: "not-found", locale };
    if (input.index === null) return { kind: "unavailable" };
    const current = own(input.index.posts, value);
    if (current !== undefined) return { kind: "rewrite", locale, path: `/${BLOG_SEGMENT}/${current}`, preview: false };
    const target = own(input.index.redirects, value) ?? (POST_ID_PATTERN.test(value) ? Number(value) : null);
    const slug = target === null ? null : slugOf(input.index.posts, target);
    if (slug === null) return { kind: "not-found", locale };
    return { kind: "redirect", location: localized(postSlugPath(slug), locale, input.defaultLocale) };
}

/** Resolve a blog request (see the module comment for the rules). */
export function resolvePostRequest(input: Input): PostDecision {
    const segment = blogSegments(input.pathname, input.locales, input.defaultLocale);
    if (segment === null) return { kind: "pass" };
    const { locale, parts } = segment;
    const [first, ...rest] = parts;
    if (first === undefined) return { kind: "pass" };
    if (first === BLOG_PREVIEW_SEGMENT) {
        if (rest.length !== 1 || !POST_ID_PATTERN.test(rest[0]!)) return { kind: "not-found", locale };
        return { kind: "rewrite", locale, path: `/${BLOG_SEGMENT}/${BLOG_PREVIEW_FOLDER}/${rest[0]}`, preview: true };
    }
    if (first === BLOG_PAGE_SEGMENT) {
        const page = pageOf(parts);
        if (page === null) return { kind: "not-found", locale };
        if (input.index === null) return { kind: "unavailable" };
        if (page > input.index.blog_pages) return { kind: "not-found", locale };
        if (page === 1) return { kind: "redirect", location: localized(blogIndexPath(), locale, input.defaultLocale) };
        return { kind: "pass" };
    }
    if (first === BLOG_CATEGORY_SEGMENT || first === BLOG_TAG_SEGMENT) {
        if (rest.length === 0) return { kind: "not-found", locale };
        return resolveArchive(first === BLOG_CATEGORY_SEGMENT ? "category" : "tag", rest[0]!, rest.slice(1), locale, input);
    }
    if (rest.length > 0) return { kind: "not-found", locale };
    return resolvePost(first, locale, input);
}

/**
 * The internal localized path a decision renders: `/{locale}{path}` for a rewrite, the template's
 * not-found segment for a miss, `null` when the proxy carries on unchanged.
 */
export function internalPostPath(decision: PostDecision, notFoundSegment: string): string | null {
    if (decision.kind === "rewrite") return `/${decision.locale}${decision.path}`;
    if (decision.kind === "not-found") return `/${decision.locale}/${notFoundSegment}`;
    return null;
}

/**
 * The most bytes the cached posts indexes of all shops take together (blog spec R12). A shop at
 * every cap sends just under 2 MB, so this keeps about 16 of those; a typical blog's index is a few
 * kilobytes, so the 200-shop count is what binds for most.
 */
export const POST_INDEX_MAX_BYTES = 32 * 1024 * 1024;

/**
 * The proxy's posts index cache: one entry per shop, fresh for a minute, served stale through an
 * outage, dropped by a `t:{slug}` or `t:{slug}:postindex` bust, bounded by count and bytes.
 */
const POST_INDEX_CACHE = createIndexCache<PostIndex>("__raaytiPostIndex", "postindex", {
    maxBytes: POST_INDEX_MAX_BYTES,
    sizeOf: jsonBytes,
});

/** The tags whose bust drops a shop's cached posts index. */
export function postIndexTags(slug: string): string[] {
    return POST_INDEX_CACHE.tags(slug);
}

/** Drop a shop's cached posts index (the webhook, on a `t:{slug}` or `t:{slug}:postindex` bust). */
export function forgetPostIndex(slug: string): void {
    POST_INDEX_CACHE.forget(slug);
}

/** Tests only. */
export function clearPostIndex(): void {
    POST_INDEX_CACHE.clear();
}

/** The shop's posts index: cached while fresh, else fetched, else a stale copy, else `null` (503). */
export function loadPostIndex(
    slug: string,
    fetchIndex: () => Promise<PostIndex | null>,
    now: number = Date.now(),
): Promise<PostIndex | null> {
    return POST_INDEX_CACHE.load(slug, fetchIndex, now);
}

function isIdMap(value: unknown): value is Record<string, number> {
    return (
        !!value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.values(value).every((id) => typeof id === "number" && Number.isInteger(id) && id > 0)
    );
}

function isArchiveMap(value: unknown): value is Record<string, PostArchive> {
    return (
        !!value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.values(value).every(
            (archive) =>
                !!archive &&
                typeof archive === "object" &&
                typeof (archive as PostArchive).id === "number" &&
                typeof (archive as PostArchive).pages === "number",
        )
    );
}

/** Whether a value has the index's shape (the proxy never trusts a body blindly). */
export function isPostIndex(value: unknown): value is PostIndex {
    if (!value || typeof value !== "object") return false;
    const index = value as Partial<PostIndex>;
    return (
        isIdMap(index.posts) &&
        isIdMap(index.redirects) &&
        isArchiveMap(index.categories) &&
        isIdMap(index.category_redirects) &&
        isArchiveMap(index.tags) &&
        typeof index.blog_pages === "number" &&
        Number.isInteger(index.blog_pages) &&
        index.blog_pages >= 1
    );
}
