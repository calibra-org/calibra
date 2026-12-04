import { Eye, Flame, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import type { Cart } from "#/lib/data";
import { routes } from "#/lib/routes";

import { type CartTab, CartView } from "../cart/cart-view";
import { ProductRail } from "../product/product-rail";
import { RecsMeasure } from "../product/recs-measure";
import { ShellHide } from "../shell/shell-hide";
import { Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";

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
    const rails = (
        <>
            {data.complete.length > 0 ? (
                <RecsMeasure widget="cart_complements" ids={data.complete.map((product) => product.id)}>
                    <ProductRail title={t("completeCart")} icon={Sparkles} products={data.complete} markRecs lazy />
                </RecsMeasure>
            ) : null}
            <ProductRail
                title={t("popular")}
                icon={Flame}
                products={data.popular}
                href={routes.products.generate(undefined, { sort: "popularity" })}
                lazy
            />
            <ProductRail
                title={t("recent")}
                icon={Eye}
                products={data.recent}
                href={routes.account.recentlyViewed.generate()}
                lazy
            />
        </>
    );
    const hasRails = data.complete.length + data.popular.length + data.recent.length > 0;
    return (
        <>
            <ShellHide parts={["mobile-footer"]} />
            <CartView initial={data.cart} initialTab={data.initialTab} rails={hasRails ? rails : undefined} />
        </>
    );
}

/** The cart's loading state: the tab row, three line rows and the summary card in their final geometry. */
export function CartSkeleton() {
    return (
        <div aria-busy="true">
            <Container className="pt-2 pb-32 lg:pt-6">
                <div className="-mx-4 flex h-12 items-center gap-6 border-b border-divider px-4 lg:mx-0 lg:px-0">
                    <Skeleton shape="line" className="h-4 w-20" />
                    <Skeleton shape="line" className="h-4 w-20" />
                </div>
                <div className="grid gap-4 pt-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-6">
                    <div className="divide-y divide-divider lg:rounded-tile lg:border lg:border-divider lg:px-5">
                        {[0, 1, 2].map((row) => (
                            <div key={row} className="flex gap-3 py-4 lg:gap-5">
                                <div className="flex w-26 shrink-0 flex-col items-center gap-3 lg:w-32">
                                    <Skeleton className="aspect-square w-full" />
                                    <Skeleton className="h-9 w-24" />
                                </div>
                                <div className="flex flex-1 flex-col gap-2 pt-1">
                                    <Skeleton shape="line" className="w-11/12" />
                                    <Skeleton shape="line" className="w-2/3" />
                                    <Skeleton shape="line" className="mt-auto w-24" />
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="space-y-3 lg:rounded-tile lg:border lg:border-divider lg:p-5">
                        <Skeleton shape="line" className="h-4 w-28" />
                        <Skeleton shape="line" className="w-full" />
                        <Skeleton shape="line" className="w-full" />
                        <Skeleton className="hidden h-12 w-full lg:block" />
                    </div>
                </div>
            </Container>
        </div>
    );
}
