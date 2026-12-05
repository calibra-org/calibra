import type { MetadataRoute } from "next";

import { sitemapEntries } from "#/lib/crawl";
import { siteUrl } from "#/lib/site";

/** `/sitemap.xml`: the home page and the final legal pages (`#/lib/crawl`). */
export default function sitemap(): MetadataRoute.Sitemap {
    return sitemapEntries(siteUrl);
}
