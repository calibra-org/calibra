import { toShopSession } from "#/lib/client/session";
import { SessionSeed } from "#/lib/client/session-seed";
import { getCart, getFavoriteIds, getMe } from "#/lib/data";

/**
 * The shopper's own state as a `<Suspense>` hole of the cached shell (docs/performance.md §3.6): it
 * reads the session and cart cookies, so it renders per request and streams in after the shell, then
 * seeds the query cache that the header badge, the bottom nav, every heart and the account menu
 * read. Until it lands they show the guest state (no count, "sign in"), in the same boxes.
 *
 * A guest without a cart costs no API call (`getCart()` / `getMe()` return `null` without cookies).
 */
export async function SessionSeedHole() {
    const [cart, me, favorites] = await Promise.all([getCart(), getMe(), getFavoriteIds()]);
    return <SessionSeed seed={{ cart, favorites: me ? (favorites ?? []) : null, session: toShopSession(me) }} />;
}
