import type { MetadataRoute } from "next";

import { robotsFile } from "#/lib/crawl";
import { indexable, siteUrl } from "#/lib/site";

/** `/robots.txt`: allowing on the production build only (`#/lib/crawl`). */
export default function robots(): MetadataRoute.Robots {
    return robotsFile(siteUrl, indexable);
}
