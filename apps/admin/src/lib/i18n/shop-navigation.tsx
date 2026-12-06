"use client";

import { createNavigation } from "next-intl/navigation";
import { type ComponentProps, useMemo } from "react";

import { useShopSlugOptional } from "#/lib/shop/shop-context";

import { routing } from "./routing";
import { prefixShopHref, stripShop } from "./shop-paths";

/**
 * The client half of the navigation wrappers (`docs/multi-workspace.md` §5.2.4). Inside a shop
 * shell, `Link` and `useRouter()` put the current shop in front of every shop-relative href, and
 * `usePathname()` strips it again, so the ~300 call sites keep using `/orders` and every active-nav
 * matcher keeps matching shop-less paths. Outside a shop (account pages) they behave exactly like
 * next-intl's. Account pages are never prefixed (their first segments are reserved), and an href
 * that already starts with the shop passes through unchanged.
 */

const base = createNavigation(routing);

type BaseLinkProps = ComponentProps<typeof base.Link>;
type BaseRouter = ReturnType<typeof base.useRouter>;
type RouterHref = Parameters<BaseRouter["push"]>[0];

/** In development, name the call site that handed in an already-prefixed path. */
function warnDoublePrefix(path: string): void {
    if (process.env.NODE_ENV !== "production") {
        console.warn(`[navigation] "${path}" already starts with the shop; pass a shop-relative path instead.`);
    }
}

/** Locale- and shop-aware `Link`. */
export function Link({ href, ...props }: BaseLinkProps) {
    const shop = useShopSlugOptional();
    return <base.Link href={prefixShopHref(shop, href, warnDoublePrefix)} {...props} />;
}

/** next-intl's `Link`, never prefixed: for account pages (`/shops`, `/account`, `/login`). */
export const AccountLink = base.Link;

/** The locale-less pathname with the shop stripped: `/aurora/orders` reads `/orders`. */
export function usePathname(): string {
    const shop = useShopSlugOptional();
    return stripShop(shop, base.usePathname());
}

/** The locale-less pathname as the browser has it, shop included. */
export const useFullPathname = base.usePathname;

/** Locale- and shop-aware router: `push` / `replace` / `prefetch` prefix the shop. */
export function useRouter(): BaseRouter {
    const router = base.useRouter();
    const shop = useShopSlugOptional();
    return useMemo(
        () => ({
            ...router,
            push: (href: RouterHref, options?: Parameters<BaseRouter["push"]>[1]) =>
                router.push(prefixShopHref(shop, href, warnDoublePrefix), options),
            replace: (href: RouterHref, options?: Parameters<BaseRouter["replace"]>[1]) =>
                router.replace(prefixShopHref(shop, href, warnDoublePrefix), options),
            prefetch: (href: RouterHref, options?: Parameters<BaseRouter["prefetch"]>[1]) =>
                router.prefetch(prefixShopHref(shop, href, warnDoublePrefix), options),
        }),
        [router, shop],
    );
}

/** next-intl's router, never prefixed: for account pages. */
export const useAccountRouter = base.useRouter;
