import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { toCardProduct } from "#/lib/client/card-product";
import { loadCart } from "#/lib/data";
import { LiveHole } from "#/lib/live-hole";
import { loadCartSuggestions } from "#/lib/page-models/cart";
import { CartSkeleton } from "#/templates/bazaar/cart/skeleton";
import { CartPageView } from "#/templates/bazaar/views/cart";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("cart");
    return { title: t("title"), robots: { index: false } };
}

/** `/cart` (bazaar): the cart and its suggestion rails, one live hole in the cached chrome. */
export default async function CartPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string | string[] }>;
}) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <LiveHole fallback={<CartSkeleton />}>
            <CartContent searchParams={searchParams} />
        </LiveHole>
    );
}

/** The shopper's cart (a failed load throws to the route's error boundary). */
async function CartContent({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
    const [query, cart] = await Promise.all([searchParams, loadCart()]);
    const suggestions = await loadCartSuggestions(cart);
    return (
        <CartPageView
            data={{
                cart,
                initialTab: query.tab === "next" ? "next" : "cart",
                complete: suggestions.complete.map(toCardProduct),
                popular: suggestions.popular.map(toCardProduct),
                recent: suggestions.recent.map(toCardProduct),
            }}
        />
    );
}
