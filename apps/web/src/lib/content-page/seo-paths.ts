/**
 * The two public SEO files every shop serves at its root. The proxy rewrites them, before the locale
 * routing, to route handlers under `app/internal/seo/[tenant]/` (outside the public surface: the
 * proxy skips `/internal/*` and Caddy answers 404 for it). Folders are named without the extension
 * so they never collide with Next's own `sitemap.xml` / `robots.txt` metadata file conventions.
 */
export type SeoRoute = "sitemap" | "robots";

/** The handler a visitor path maps to, or `null` for any other path. */
export function seoRoute(pathname: string): SeoRoute | null {
    if (pathname === "/sitemap.xml") return "sitemap";
    if (pathname === "/robots.txt") return "robots";
    return null;
}
