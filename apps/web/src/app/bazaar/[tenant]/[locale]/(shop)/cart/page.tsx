import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { toCardProduct } from "#/lib/client/card-product";
import { loadCart } from "#/lib/data";
import { loadCartSuggestions } from "#/lib/page-models/cart";
import { CartPageView } from "#/templates/bazaar/views/cart";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("cart");
    return { title: t("title"), robots: { index: false } };
}

/** `/cart` (bazaar): the cart (a failed load throws to the route's error boundary) and its suggestion rails. */
export default async function CartPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string | string[] }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const cart = await loadCart();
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
