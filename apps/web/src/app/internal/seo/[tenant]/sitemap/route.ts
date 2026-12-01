import { sitemapXml } from "#/lib/content-page/seo";
import { seoSitemap } from "#/lib/content-page/seo-route";

/**
 * The shop's `/sitemap.xml` (the proxy rewrites it here, outside the locale routing): the home page
 * and every live, indexable content page, from the cached `sitemap` loader (busted by publishes,
 * renames, visibility and `noindex` changes).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ tenant: string }> }): Promise<Response> {
    const sitemap = await seoSitemap((await params).tenant);
    if (sitemap === undefined) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    if (sitemap === null) {
        return new Response("Unavailable", { status: 503, headers: { "retry-after": "30", "cache-control": "no-store" } });
    }
    return new Response(sitemapXml(sitemap), {
        headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" },
    });
}
