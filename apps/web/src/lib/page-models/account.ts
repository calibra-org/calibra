import "server-only";
import {
    type AccountOrder,
    type AwaitingReview,
    getAccountOrders,
    getAwaitingReviews,
    getOrderTabCounts,
    getProfile,
    type ShopperProfile,
} from "#/lib/account-data";
import type { OrderTabCounts } from "#/lib/account-orders";
import { getMe, getRecentlyViewed, getWishlists, type Product, type Wishlist } from "#/lib/data";

/** Everything the account overview renders, loaded in parallel; every part degrades on its own. */
export interface AccountOverview {
    firstName: string;
    lastName: string;
    phone: string | null;
    profile: ShopperProfile | null;
    counts: OrderTabCounts | null;
    recentOrders: AccountOrder[];
    awaiting: AwaitingReview[];
    recentlyViewed: Product[];
    lists: Wishlist[];
}

/**
 * The account overview bundle (template-agnostic): identity, order tab counts, the latest orders,
 * products waiting for a review, recently viewed products and the shopper's lists. A failing side
 * call becomes an empty part instead of failing the page.
 */
export async function loadAccountOverview(
    options: { recentOrders?: number; recentlyViewed?: number } = {},
): Promise<AccountOverview> {
    const [me, profile, counts, recent, awaiting, viewed, lists] = await Promise.all([
        getMe(),
        getProfile().catch(() => null),
        getOrderTabCounts(),
        getAccountOrders(null, 1, options.recentOrders ?? 2).catch(() => null),
        getAwaitingReviews().catch(() => [] as AwaitingReview[]),
        getRecentlyViewed(options.recentlyViewed ?? 12).catch(() => []),
        getWishlists().catch(() => [] as Wishlist[]),
    ]);
    return {
        firstName: profile?.first_name ?? me?.customer?.first_name ?? "",
        lastName: profile?.last_name ?? me?.customer?.last_name ?? "",
        phone: profile?.phone ?? me?.customer?.phone ?? null,
        profile,
        counts,
        recentOrders: recent?.data ?? [],
        awaiting,
        recentlyViewed: viewed.map((row) => row.product),
        lists,
    };
}
