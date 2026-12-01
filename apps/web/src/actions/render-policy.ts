/**
 * Which templates still render personal state (cart badge, hearts, the signed-in header, account
 * lists) on the server and therefore need a server re-render after a write. Pure module: the
 * actions read the proxy's template header and ask this table; the tests check it directly.
 *
 * - `bazaar` reads the cart, favourites and session from the shared client query cache, which every
 *   mutation updates from its own result, and its account screens re-render themselves
 *   (`router.refresh()`) only where server output changed. A server re-render after every write
 *   would re-run the whole page (≈ 20 API calls, ≈ 150–200 KB of RSC) and re-prefetch every link.
 * - `default` (and any template not listed) renders those parts on the server: it keeps the
 *   re-render.
 */
const CLIENT_CACHE_TEMPLATES: ReadonlySet<string> = new Set(["bazaar"]);

/** Whether a write made from a page of `template` must re-render that page on the server. */
export function needsServerRefresh(template: string | null | undefined): boolean {
    return !(template && CLIENT_CACHE_TEMPLATES.has(template));
}
