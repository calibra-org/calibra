/**
 * Destinations that are NOT pages of the app the link is drawn in: another origin (the storefront,
 * the console, a provider), a mail or phone link, or a same-origin host route the app serves itself
 * (`/api/…` route handlers, downloads). They never come from a route table, and a route table never
 * produces one.
 */

const ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;
const HOST_ROUTE = /^\/api\//;

/**
 * Mark `url` as a destination off the app's page tree. It must be absolute (`https://`, `http://`,
 * `mailto:`, `tel:`) or a same-origin host route under `/api/`. Anything else throws: an in-app page
 * comes from the route table, never through here.
 */
export function externalHref(url: string): string {
    if (ABSOLUTE.test(url) || HOST_ROUTE.test(url)) return url;
    throw new Error(`externalHref takes an absolute URL or an /api/ host route, not ${JSON.stringify(url)}`);
}

/**
 * `path` (from a route table, locale-less) on another app's `origin`, for cross-app links such as
 * the admin's "View shop" or the console's "Open admin". A trailing slash on the origin is dropped.
 */
export function absoluteHref(origin: string, path: string): string {
    if (!ABSOLUTE.test(origin)) throw new Error(`absoluteHref takes an absolute origin, not ${JSON.stringify(origin)}`);
    if (!path.startsWith("/") || path.startsWith("//"))
        throw new Error(`absoluteHref takes a rooted path, not ${JSON.stringify(path)}`);
    return `${origin.replace(/\/+$/, "")}${path}`;
}
