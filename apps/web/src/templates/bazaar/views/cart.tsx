import { Flame, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import type { Cart } from "#/lib/data";
import { routes } from "#/lib/routes";

import { type CartTab, CartView } from "../cart/cart-view";
import { ProductRail } from "../product/product-rail";
import { RecentlyViewedRail } from "../product/recently-viewed-rail";
import { RecsMeasure } from "../product/recs-measure";
import { ShellHide } from "../shell/shell-hide";

export interface CartViewData {
    cart: Cart | null;
    initialTab: CartTab;
    complete: CardProduct[];
    popular: CardProduct[];
    recent: CardProduct[];
}

/**
 * `/cart`: the cart island plus server-rendered suggestion rails ("complete your cart" from the
 * related products of what is in it, popular picks for an empty cart, recently viewed).
 */
export function CartPageView({ data }: { data: CartViewData }) {
    const t = useTranslations("bazaar.cart");
    const empty = (data.cart?.items?.length ?? 0) === 0;
    /**
     * The shopper's own recently viewed products: the account's list (server) for a signed-in shopper,
     * else this browser's list, read after hydration (W4 / W14).
     */
    const recent = (
        <RecentlyViewedRail
            initial={data.recent.length > 0 ? data.recent : undefined}
            title={t("recent")}
            href={routes.account.recentlyViewed.generate()}
        />
    );
    const popular = (
        <ProductRail
            title={t("popular")}
            icon={Flame}
            products={data.popular}
            href={routes.products.generate(undefined, { sort: "popularity" })}
            lazy
        />
    );
    /**
     * An empty cart is not a dead end (W14, `docs/recommendations-reference.md`): what the shopper looked at,
     * then the best sellers (saved-for-later items have their own tab above). A list resolved on the
     * server (a member's) goes first; a guest's list is read in the browser after hydration, so it goes
     * BELOW the server-rendered best sellers: a rail that appears late never pushes painted content down.
     */
    const serverRecent = data.recent.length > 0;
    const rails = empty ? (
        <>
            {serverRecent ? recent : null}
            {popular}
            {serverRecent ? null : recent}
        </>
    ) : (
        <>
            {data.complete.length > 0 ? (
                <RecsMeasure widget="cart_complements" ids={data.complete.map((product) => product.id)}>
                    <ProductRail title={t("completeCart")} icon={Sparkles} products={data.complete} markRecs lazy />
                </RecsMeasure>
            ) : null}
            {popular}
            {recent}
        </>
    );
    return (
        <>
            <ShellHide parts={["mobile-footer"]} />
            <CartView initial={data.cart} initialTab={data.initialTab} rails={rails} />
        </>
    );
}
