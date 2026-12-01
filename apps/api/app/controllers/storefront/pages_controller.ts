import type { HttpContext } from "@adonisjs/core/http";
import { PAGE_ID_PATTERN } from "@calibra/links";

import { pageNotFound } from "#services/pages/page_rules";
import { loadPageIndex, loadPageSitemap, loadPublishedPage } from "#services/pages/published_pages";

/**
 * Public content pages (spec §6.1). All three reads are cached and run no SQL on a hit (they are
 * lazy-tenant paths). A page id is checked against the cached index before any page read, and a
 * page that is not live is a 404 that is never cached, so enumerating ids costs one cached index read
 * each.
 */
export default class StorefrontPagesController {
    /** `GET /api/v1/storefront/pages/index` — live slugs + old-slug redirects (the proxy resolves against it). */
    async index() {
        return { data: await loadPageIndex() };
    }

    /** `GET /api/v1/storefront/pages/sitemap` — live, indexable pages with `lastmod`. */
    async sitemap() {
        return { data: await loadPageSitemap() };
    }

    /** `GET /api/v1/storefront/pages/{id}` — one live page's published body and meta, or 404. */
    async show(ctx: HttpContext) {
        const raw = String(ctx.params.id ?? "");
        if (!PAGE_ID_PATTERN.test(raw)) throw pageNotFound(ctx);
        const id = Number(raw);
        const index = await loadPageIndex();
        if (!index.pages.some((page) => page.id === id)) throw pageNotFound(ctx);
        const page = await loadPublishedPage(id, ctx.i18n.locale, new Date());
        if (!page) throw pageNotFound(ctx);
        return { data: page };
    }
}
