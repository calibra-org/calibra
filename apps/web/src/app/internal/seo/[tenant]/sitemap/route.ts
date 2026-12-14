import { blogSitemapRows } from "#/lib/blog/seo";
import { sitemapXml } from "#/lib/content-page/seo";
import { seoBlogSitemap, seoSitemap } from "#/lib/content-page/seo-route";

/**
 * The shop's `/sitemap.xml` (the proxy rewrites it here, outside the locale routing): the home page,
 * every live, indexable content page and the blog (its index and live, indexable posts), from the
 * cached `sitemap` loaders (busted by publishes, renames, visibility and `noindex` changes). The
 * pages and the blog are read in parallel; a blog read that fails leaves the blog out rather than
 * failing the whole sitemap.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ tenant: string }> }): Promise<Response> {
    const tenant = (await params).tenant;
    const [sitemap, blog] = await Promise.all([seoSitemap(tenant), seoBlogSitemap(tenant)]);
    if (sitemap === undefined) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    if (sitemap === null) {
        return new Response("Unavailable", { status: 503, headers: { "retry-after": "30", "cache-control": "no-store" } });
    }
    return new Response(sitemapXml(sitemap, blog ? blogSitemapRows(blog) : []), {
        headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" },
    });
}
