import { createShopRoutes, defineRoute } from "@raayti/shared/routes";

import { pathSegment } from "#/lib/url-segment";

/**
 * The storefront's route table: every public page, declared once (`@raayti/shared/routes`'s
 * `createShopRoutes`, shared with the panels' "View on shop" links), plus the storefront's own
 * pages outside the shop trees.
 *
 * Link by naming an entry, never by spelling a path (`raayti/no-raw-internal-path`):
 * `routes.product.generate({ slug })`, `routes.login.generate(undefined, { next })`. Paths are the
 * public, locale-less ones; the locale-aware `Link` / `ShopLink` / `router` / `redirect` add the
 * `/en` prefix and the proxy rewrites them into the shop's template tree. Slug segments are encoded
 * with `pathSegment` (Persian letters stay UTF-8); a redirect's `Location` or a canonical URL that
 * must stay percent-encoded goes through `encodedHref`. `routes.test.ts` checks the table against
 * both template trees.
 */
export const routes = {
    ...createShopRoutes({ encode: pathSegment }),
    /** The Composer's editor shell (its own root layout, outside the proxy and the locale). */
    editor: defineRoute("/__editor"),
} as const;

/**
 * `href` with every non-ASCII character percent-encoded, which is exactly the
 * `encodeURIComponent` form of a `pathSegment` path: for a redirect `Location` or a canonical URL.
 */
export function encodedHref(href: string): string {
    return href.replace(/[\u0080-\u{10FFFF}]/gu, (char) => encodeURIComponent(char));
}
