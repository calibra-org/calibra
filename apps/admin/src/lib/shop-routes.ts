import { createShopRoutes } from "@raayti/shared/routes";

/**
 * The storefront's public pages, for "View on shop" links. Its own module, so only the screens that
 * link into the shop carry the table. Never handed to the admin's `Link`: put the path on the shop's
 * origin with `absoluteHref(storefrontUrl, shopRoutes.product.generate({ slug }))`.
 */
export const shopRoutes = createShopRoutes();
