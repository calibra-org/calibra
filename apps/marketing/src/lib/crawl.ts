import type { MetadataRoute } from "next";

import { legal, type LegalPage, type LegalStatus } from "#/content/legal";
import { routes } from "#/lib/routes";

/**
 * `robots.txt` (PLAN P6.2, analysis 09 §6.2). The production build allows everything public and
 * names the sitemap; every other build (a laptop, a spin, staging) disallows the whole site.
 * `/signup` and the legal drafts are kept out of the index by their own `noindex`, not here: a
 * disallowed page can still be indexed from links, without ever reading its `noindex`.
 */
export function robotsFile(base: URL, indexable: boolean): MetadataRoute.Robots {
    if (!indexable) return { rules: { userAgent: "*", disallow: "/" } };
    return {
        rules: { userAgent: "*", allow: "/" },
        sitemap: new URL("/sitemap.xml", base).href,
        host: base.host,
    };
}

/**
 * The sitemap (PLAN P6.2): `/` and `/brand`, plus each legal page once its text is final (a draft is `noindex`,
 * and a sitemap must list only pages that may be indexed). No `lastModified`: the site has no
 * honest per-page date (the build time would change on every deploy), and search engines ignore a
 * date they find unreliable. `/signup`, the 404 and the dev-only OG preview are never listed.
 */
export function sitemapEntries(base: URL, status: Record<LegalPage, LegalStatus> = legal): MetadataRoute.Sitemap {
    const finals = (Object.keys(status) as LegalPage[]).filter((page) => status[page] === "final");
    return [routes.home.generate(), routes.brand.generate(), ...finals.map((page) => routes[page].generate())].map((path) => ({
        url: new URL(path, base).href,
    }));
}
