import { RecentRail } from "#/components/recently-viewed/recent-rail";
import { getMe, getRecentlyViewed } from "#/lib/data";

/**
 * Server entry for the recently viewed rail (home, product page, cart): loads a signed-in shopper's
 * list on the server, or hands off to the browser list for guests.
 */
export async function RecentlyViewedSection({ excludeId = null }: { excludeId?: number | null }) {
    const me = await getMe();
    const initial = me ? (await getRecentlyViewed(13)).map((row) => row.product) : null;
    return <RecentRail initial={initial} excludeId={excludeId} />;
}
