import { flattenRoutes } from "@raayti/shared/routes";

import { routes } from "#/lib/routes";
import { ADMIN_RESERVED_SEGMENTS } from "#/lib/tenant/constants";

/**
 * Pure path rules behind the navigation wrappers (`docs/multi-workspace.md` §5.2.4): the app's
 * links are shop-relative (`/orders`), and the wrappers put the current shop in front
 * (`/aurora/orders`). Kept free of React so the rules are unit tested on their own.
 */

/** A next-intl href: a path string or a `{ pathname, query, hash }` object. */
export type ShopHref = string | { pathname?: string | null };

/**
 * The first segments of every shop page (`dashboard`, `orders`, …). A shop whose slug is one of
 * them (a shop called `orders`) makes `/orders/…` ambiguous, so for such a shop the wrapper always
 * prefixes instead of guessing the path is already prefixed.
 */
export const SHOP_TOP_SEGMENTS: ReadonlySet<string> = new Set(
    flattenRoutes(routes)
        .map((route) => route.directory.split("/")[1] ?? "")
        .filter((segment) => segment.length > 0),
);

/** Shop pages without a parameter (`/orders`, `/settings/team`): the ones a shop switch can carry. */
const STATIC_SHOP_PAGES: ReadonlySet<string> = new Set(
    flattenRoutes(routes)
        .map((route) => route.directory)
        .filter((directory) => !directory.includes("[") && directory !== "/"),
);

/** Whether `path` already starts with `/<shop>` (and so must not be prefixed again). */
function alreadyPrefixed(shop: string, path: string): boolean {
    if (SHOP_TOP_SEGMENTS.has(shop)) return false;
    return path === `/${shop}` || path.startsWith(`/${shop}/`) || path.startsWith(`/${shop}?`) || path.startsWith(`/${shop}#`);
}

/** The first segment of an absolute path. */
function firstSegment(path: string): string {
    return path.slice(1).split(/[/?#]/, 1)[0] ?? "";
}

/**
 * `path` under `shop`: `/orders` → `/aurora/orders`, `/` → `/aurora`. Left unchanged: no shop,
 * a relative or query-only href (`?sheets=…`), an account page (`/login`, `/shops`, `/account`, …:
 * reserved first segments), and a path that already starts with the shop (never double-prefixed;
 * `onDoublePrefix` names the call site in development).
 */
export function prefixShop(shop: string | null | undefined, path: string, onDoublePrefix?: (path: string) => void): string {
    if (!shop || !path.startsWith("/") || path.startsWith("//")) return path;
    if (ADMIN_RESERVED_SEGMENTS.has(firstSegment(path))) return path;
    if (alreadyPrefixed(shop, path)) {
        onDoublePrefix?.(path);
        return path;
    }
    if (path === "/") return `/${shop}`;
    if (path.startsWith("/?") || path.startsWith("/#")) return `/${shop}${path.slice(1)}`;
    return `/${shop}${path}`;
}

/** {@link prefixShop} for either href form. */
export function prefixShopHref<T extends ShopHref>(
    shop: string | null | undefined,
    href: T,
    onDoublePrefix?: (path: string) => void,
): T {
    if (typeof href === "string") return prefixShop(shop, href, onDoublePrefix) as T;
    const object: Exclude<ShopHref, string> = href;
    if (typeof object.pathname !== "string") return href;
    return { ...object, pathname: prefixShop(shop, object.pathname, onDoublePrefix) } as T;
}

/**
 * The shop-relative pathname of a locale-less pathname: `/aurora/orders` → `/orders`,
 * `/aurora` → `/`. Unchanged when it is not under `shop`.
 */
export function stripShop(shop: string | null | undefined, pathname: string): string {
    if (!shop) return pathname;
    if (pathname === `/${shop}`) return "/";
    if (pathname.startsWith(`/${shop}/`)) return pathname.slice(shop.length + 1);
    return pathname;
}

/**
 * The path to carry into another shop when switching: a page without a parameter keeps its path
 * (`/orders`, `/settings/team`) and drops the query (filters name the other shop's records); a
 * record page (`/orders/12`, `/settings/general`) falls back to the dashboard.
 */
export function carryPath(shopRelativePath: string): string {
    const path = (shopRelativePath.split(/[?#]/, 1)[0] ?? "/").replace(/\/+$/, "");
    return STATIC_SHOP_PAGES.has(path) ? path : "/dashboard";
}
