import { robotsTxt } from "#/lib/content-page/seo";
import { seoSitemap } from "#/lib/content-page/seo-route";

/**
 * The shop's `/robots.txt` (the proxy rewrites it here, outside the locale routing). It names the
 * sitemap on the shop's primary origin, which comes with the cached sitemap payload; while the API is
 * unreachable it still answers, with the request's own origin.
 */
export async function GET(request: Request, { params }: { params: Promise<{ tenant: string }> }): Promise<Response> {
    const sitemap = await seoSitemap((await params).tenant);
    if (sitemap === undefined) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    const base = sitemap?.base_url ?? new URL(request.url).origin;
    return new Response(robotsTxt(base), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
    });
}
