import type { Locale } from "@raayti/shared/i18n";
import { createNavigation } from "next-intl/navigation";

import { routing } from "./routing";
import { prefixShopHref } from "./shop-paths";

/**
 * Locale- and shop-aware navigation (`docs/multi-workspace.md` §5.2.4). Always import these instead
 * of the bare Next.js equivalents. Hrefs are shop-relative (`routes.orders.list.generate()` is
 * `/orders`): inside a shop the client `Link` / `useRouter()` add the current shop
 * (`/aurora/orders`, `/en/aurora/orders`) and `usePathname()` strips it again. The server helpers
 * take the shop explicitly: `shop: null` for an account page.
 */

export { AccountLink, Link, useAccountRouter, useFullPathname, usePathname, useRouter } from "./shop-navigation";

/** Pending state of the enclosing {@link Link} (next-intl's `Link` renders `next/link`, so it applies as-is). */
export { useLinkStatus } from "next/link";

const base = createNavigation(routing);

type BaseHref = Parameters<typeof base.getPathname>[0]["href"];

interface ShopPathArgs {
    href: BaseHref;
    locale: string;
    /** The shop the href belongs to, or `null` for an account page (login, shops, account). */
    shop: string | null;
}

/** The URL path for `href` in `locale` under `shop`: `/orders` → `/en/aurora/orders`. */
export function getPathname({ href, locale, shop }: ShopPathArgs): string {
    return base.getPathname({ href: prefixShopHref(shop, href), locale: locale as Locale });
}

/** Server redirect to `href` in `locale` under `shop` (`shop: null` for an account page). */
export function redirect({ href, locale, shop }: ShopPathArgs): never {
    return base.redirect({ href: prefixShopHref(shop, href), locale: locale as Locale });
}

/**
 * The full path of `href` in another shop, for the switcher and the picker. Cross-shop links are
 * plain `<a>` with a full navigation, never a soft `Link`, so no React tree, query cache, settle
 * timer or SSE stream of one shop survives into the next.
 */
export function crossShopHref(slug: string, href: string, locale: string): string {
    return getPathname({ href, locale, shop: slug });
}
