import { getTranslations } from "next-intl/server";

import { feedXml } from "#/lib/blog/feed";
import { seoFeed } from "#/lib/content-page/seo-route";

/**
 * The blog's `/blog/feed.xml` (Persian only in v1; the proxy rewrites it here before the locale
 * routing, and `/en/blog/feed.xml` is a 404): the shop's latest 30 live posts as an RSS 2.0 summary
 * feed, from the cached `posts` loader (busted by every publish).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ tenant: string }> }): Promise<Response> {
    const feed = await seoFeed((await params).tenant);
    if (feed === undefined) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    if (feed === null) {
        return new Response("Unavailable", { status: 503, headers: { "retry-after": "30", "cache-control": "no-store" } });
    }
    const t = await getTranslations({ locale: "fa", namespace: "Blog" });
    return new Response(feedXml(feed, { title: t("heading") }), {
        headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=300" },
    });
}
