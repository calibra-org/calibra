import type { HttpContext } from "@adonisjs/core/http";
import { PAGE_ID_PATTERN } from "@calibra/links";

import { storefrontConfig } from "#config/storefront";
import { pageNotFound } from "#services/pages/page_rules";
import { loadPageIndex, loadPageSitemap, loadPublishedPage } from "#services/pages/published_pages";
import { verifyRevalidateSignature } from "#services/storefront_revalidate/signature";

/** The header the storefront proxy signs its index request with. */
export const PAGES_INDEX_SIGNATURE_HEADER = "x-calibra-pages-index";

const TENANT_HEADER = "x-calibra-tenant";

/**
 * Public content pages (spec §6.1). All three reads are cached and run no SQL on a hit (they are
 * lazy-tenant paths). A page id is checked against the cached index before any page read, and a
 * page that is not live is a 404 that is never cached, so enumerating ids costs one cached index read
 * each.
 */
export default class StorefrontPagesController {
    /**
     * `GET /api/v1/storefront/pages/index` — live slugs + old-slug redirects (the proxy resolves
     * against it). It names unlisted pages and every old slug, so with the shared secret configured
     * only the storefront proxy's signed request is served (`x-calibra-pages-index`, HMAC over
     * `t + "." + "pages-index|" + tenant header`, ±300 s); anything else is the same 404 as a route
     * that does not exist.
     */
    async index(ctx: HttpContext) {
        const secret = storefrontConfig.pagesIndex.secret;
        if (secret) {
            const ref = ctx.request.header(TENANT_HEADER) ?? "";
            const header = ctx.request.header(PAGES_INDEX_SIGNATURE_HEADER);
            if (!verifyRevalidateSignature(`pages-index|${ref}`, header, secret, Math.floor(Date.now() / 1000))) {
                throw pageNotFound(ctx);
            }
        }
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
