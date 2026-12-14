/**
 * The public SEO files every shop serves: the sitemap and robots file at its root, and the blog's
 * RSS feed (`/blog/feed.xml`, Persian only in v1: `/en/blog/feed.xml` is a 404). The proxy rewrites them, before the locale
 * routing, to route handlers under `app/internal/seo/[tenant]/` (outside the public surface: the
 * proxy skips `/internal/*` and Caddy answers 404 for it). Folders are named without the extension
 * so they never collide with Next's own `sitemap.xml` / `robots.txt` metadata file conventions.
 */
export type SeoRoute = "sitemap" | "robots" | "feed";

/** The handler a visitor path maps to, or `null` for any other path. */
export function seoRoute(pathname: string): SeoRoute | null {
    if (pathname === "/sitemap.xml") return "sitemap";
    if (pathname === "/robots.txt") return "robots";
    if (pathname === "/blog/feed.xml") return "feed";
    return null;
}
