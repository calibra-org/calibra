import { PAGE_ID_PATTERN, pageSlugPath, PAGES_SEGMENT } from "@raayti/links";

import { createIndexCache, signedIndexHeader } from "./proxy-index";

/**
 * Content page resolution in the proxy (docs/pages.md §7.1). The bazaar shop layout streams a
 * loading shell, so once a page started rendering it can no longer answer a real 301 or 404. The
 * proxy runs before any render, so `/pages/{slug}` is resolved here against the shop's page index:
 *
 * - the current slug → an internal rewrite to `/pages/{id}` (the visitor's URL is unchanged);
 * - an old slug, or a known id → a real `301` to the current slug, cached by browsers for a day;
 * - anything else → the template's not-found path: a real 404, rendered locally, never shared.
 *
 * Only EXACT matches resolve. A case variant, another percent encoding, leading zeros or Persian
 * digits are not normalized to a match, so N variants of a URL cost no shared cache entry and no
 * API call beyond the one cached index. Pure apart from the in-process index cache below: the proxy
 * builds the responses ({@link pageStep} returns a decision).
 */

/** The page index as `GET /storefront/pages/index` returns it (live pages only). */
export interface PageIndex {
    pages: { id: number; slug: string }[];
    redirects: Record<string, number>;
}

/** What the proxy does with a request. */
export type PageDecision =
    /** Not a `/pages/{one segment}` request: the proxy carries on as before. */
    | { kind: "pass" }
    /** Render the internal localized path `/{locale}/pages/{id}`. */
    | { kind: "rewrite"; id: number; locale: string }
    /** `301` to `location` (localized, query dropped). */
    | { kind: "redirect"; location: string }
    /** Render the template's 404 (status 404, kept out of the shared cache). */
    | { kind: "not-found"; locale: string }
    /** The index is unreachable and nothing is cached: `503` with `Retry-After`. */
    | { kind: "unavailable" };

/**
 * The header the proxy signs its page index request with (`t=<unix s>,v1=<hex HMAC-SHA256>` over
 * `t + "." + "pages-index|" + tenantRef`, key `STOREFRONT_REVALIDATE_SECRET`). The index lists every
 * live page, unlisted (`noindex`) ones and old slugs included, so the API serves it only to the
 * proxy when the secret is configured.
 */
export const PAGE_INDEX_SIGNATURE_HEADER = "x-raayti-pages-index";

/** What the page index signature covers for a shop (`ref` is the tenant header's value). */
export function pageIndexSignedBody(ref: string): string {
    return `pages-index|${ref}`;
}

/** The page index signature header for `ref` at `nowSeconds`, or `null` without a secret (Web Crypto: proxy-safe). */
export function pageIndexSignature(
    ref: string,
    nowSeconds: number,
    secret: string | undefined = process.env.STOREFRONT_REVALIDATE_SECRET,
): Promise<string | null> {
    return signedIndexHeader(pageIndexSignedBody(ref), nowSeconds, secret);
}

/** `Cache-Control` of a slug redirect: browsers keep a bare 301 forever, so a rename-back loops a day at most. */
export const REDIRECT_CACHE_CONTROL = "public, max-age=86400";

/** `Retry-After` (seconds) when the index is down and nothing is cached. */
export const UNAVAILABLE_RETRY_AFTER = "30";

/**
 * The locale and the raw (still encoded) page segment of a visitor path `/pages/{x}` or
 * `/{locale}/pages/{x}`, or `null` for any other path (`/pages`, `/pages/a/b`, `/products`).
 */
export function pageSegment(
    pathname: string,
    locales: readonly string[],
    defaultLocale: string,
): { locale: string; raw: string } | null {
    const segments = pathname.split("/").filter((part, index) => index > 0);
    if (segments.at(-1) === "") segments.pop();
    const locale = segments[0] !== undefined && locales.includes(segments[0]) ? segments[0] : null;
    const rest = locale === null ? segments : segments.slice(1);
    if (rest.length !== 2 || rest[0] !== PAGES_SEGMENT || !rest[1]) return null;
    return { locale: locale ?? defaultLocale, raw: rest[1] };
}

/**
 * The segment decoded ONCE, or `null` when it is not in its one canonical encoding: what a browser
 * sends for a slug link (`encodeURIComponent`, upper-case hex). Malformed escapes, lower-case hex
 * and needlessly escaped ASCII (`%61bout`) are variants, and variants never match.
 */
export function canonicalSegment(raw: string): string | null {
    let decoded: string;
    try {
        decoded = decodeURIComponent(raw);
    } catch {
        return null;
    }
    return encodeURIComponent(decoded) === raw ? decoded : null;
}

/** The visitor path of a page slug in `locale` (`/pages/x`, `/en/pages/x`). */
export function localizedPagePath(slug: string, locale: string, defaultLocale: string): string {
    return `${locale === defaultLocale ? "" : `/${locale}`}${pageSlugPath(slug)}`;
}

/**
 * Resolve a page request. `frame` is the editor's canvas frame (an editor cookie and `?_cmp=frame`):
 * there an id always renders (a draft has no slug in the index), and the route itself checks the
 * editor session before it shows anything but the live version. `index` is `null` when it could not
 * be read.
 */
export function resolvePageRequest(input: {
    pathname: string;
    locales: readonly string[];
    defaultLocale: string;
    frame: boolean;
    index: PageIndex | null;
}): PageDecision {
    const segment = pageSegment(input.pathname, input.locales, input.defaultLocale);
    if (segment === null) return { kind: "pass" };
    const { locale, raw } = segment;
    if (input.frame && PAGE_ID_PATTERN.test(raw)) return { kind: "rewrite", id: Number(raw), locale };
    const value = canonicalSegment(raw);
    if (value === null) return { kind: "not-found", locale };
    if (input.index === null) return { kind: "unavailable" };
    const current = input.index.pages.find((page) => page.slug === value);
    if (current) return { kind: "rewrite", id: current.id, locale };
    const target = Object.hasOwn(input.index.redirects, value)
        ? input.index.redirects[value]
        : PAGE_ID_PATTERN.test(value)
          ? Number(value)
          : null;
    const page = target === null ? undefined : input.index.pages.find((entry) => entry.id === target);
    if (page) return { kind: "redirect", location: localizedPagePath(page.slug, locale, input.defaultLocale) };
    return { kind: "not-found", locale };
}

/**
 * The internal localized path a decision renders: `/{locale}/pages/{id}` for a page, the template's
 * not-found segment for a miss, `null` when the proxy carries on unchanged.
 */
export function internalPagePath(decision: PageDecision, notFoundSegment: string): string | null {
    if (decision.kind === "rewrite") return `/${decision.locale}/${PAGES_SEGMENT}/${decision.id}`;
    if (decision.kind === "not-found") return `/${decision.locale}/${notFoundSegment}`;
    return null;
}

/**
 * Whether a path is a page request at all (the proxy only reads the index for those), without
 * deciding anything.
 */
export function isPageRequest(pathname: string, locales: readonly string[], defaultLocale: string): boolean {
    return pageSegment(pathname, locales, defaultLocale) !== null;
}

export { INDEX_MAX_SHOPS, INDEX_STALE_MS, INDEX_TTL_MS } from "./proxy-index";

/**
 * The proxy's page index cache ({@link createIndexCache}): one entry per shop, fresh for a minute,
 * served stale through an outage, dropped by a `t:{slug}` or `t:{slug}:pages` bust.
 */
const PAGE_INDEX_CACHE = createIndexCache<PageIndex>("__raaytiPageIndex", "pages");

/** The tags whose bust drops a shop's cached index. */
export function pageIndexTags(slug: string): string[] {
    return PAGE_INDEX_CACHE.tags(slug);
}

/** A shop's cached index (`fresh`, or `stale` for an outage), `undefined` when there is nothing usable. */
export function cachedPageIndex(slug: string, now: number = Date.now()): { index: PageIndex; fresh: boolean } | undefined {
    return PAGE_INDEX_CACHE.cached(slug, now);
}

/** Remember a shop's index. */
export function rememberPageIndex(slug: string, index: PageIndex, now: number = Date.now()): void {
    PAGE_INDEX_CACHE.remember(slug, index, now);
}

/** Drop a shop's cached index (the webhook, on a `t:{slug}` or `t:{slug}:pages` bust). */
export function forgetPageIndex(slug: string): void {
    PAGE_INDEX_CACHE.forget(slug);
}

/** Tests only. */
export function clearPageIndex(): void {
    PAGE_INDEX_CACHE.clear();
}

/** Whether a value has the index's shape (the proxy never trusts a body blindly). */
export function isPageIndex(value: unknown): value is PageIndex {
    if (!value || typeof value !== "object") return false;
    const { pages, redirects } = value as Partial<PageIndex>;
    return (
        Array.isArray(pages) &&
        pages.every((page) => page && typeof page.id === "number" && typeof page.slug === "string") &&
        !!redirects &&
        typeof redirects === "object" &&
        Object.values(redirects).every((id) => typeof id === "number")
    );
}

/**
 * The shop's page index: the cached one while fresh, else `fetchIndex()` (remembered on success),
 * else a stale cached one, else `null` (the proxy answers 503).
 */
export function loadPageIndex(
    slug: string,
    fetchIndex: () => Promise<PageIndex | null>,
    now: number = Date.now(),
): Promise<PageIndex | null> {
    return PAGE_INDEX_CACHE.load(slug, fetchIndex, now);
}
