import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CartView } from "#/components/cart/cart-view";
import { ProductRail } from "#/components/product/product-rail";
import { RecentlyViewedSection } from "#/components/recently-viewed/recent-section";
import { PageHeader } from "#/components/ui/misc";
import { loadCart, productRail } from "#/lib/data";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("cart");
    return { title: t("title"), robots: { index: false } };
}

/**
 * The shopper's cart, server-rendered from the API and then managed client-side through server
 * actions. An empty cart suggests popular products instead of a dead end.
 */
export default async function CartPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string | string[] }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const [t, cart] = await Promise.all([getTranslations("cart"), loadCart()]);
    const empty = !cart || cart.items.length === 0;
    const popular = empty ? await productRail({ sort: "popularity", limit: 10 }) : [];
    return (
        <div className="space-y-12">
            <div>
                <PageHeader title={t("title")} />
                <CartView
                    initial={cart}
                    initialTab={query.tab === "next" ? "next" : "cart"}
                    emptyExtra={
                        popular.length > 0 ? (
                            <ProductRail title={t("popularPicks")} products={popular} href={routes.products.generate()} />
                        ) : null
                    }
                />
            </div>
            <RecentlyViewedSection />
        </div>
    );
}
