import { Flame } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { toCardProduct } from "#/lib/client/card-product";
import { listProducts } from "#/lib/data";
import { routes } from "#/lib/routes";
import { ProductRail } from "#/templates/bazaar/product/product-rail";
import { ProductRailSkeleton } from "#/templates/bazaar/product/skeletons";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { NotFoundView } from "#/templates/bazaar/views/system";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("errors");
    return { title: t("notFoundTitle"), robots: { index: false } };
}

/**
 * 404 inside the shop chrome (unknown route, product, category, order), with category chips and the
 * shop's best sellers (W14: never a dead end; public and cached, the same for every shopper).
 */
export default async function ShopNotFound() {
    const [{ tree }, t] = await Promise.all([getBazaarShell(), getTranslations("bazaar.home")]);
    return (
        <NotFoundView
            tree={tree}
            after={
                <Suspense fallback={<ProductRailSkeleton title={t("bestSellers")} icon={Flame} />}>
                    <BestSellers />
                </Suspense>
            }
        />
    );
}

/** The message and the way back never wait for this list. */
async function BestSellers() {
    const [best, t] = await Promise.all([
        listProducts({ sort: "popularity", limit: 12, fields: "card" }).catch(() => null),
        getTranslations("bazaar.home"),
    ]);
    const products = (best?.data ?? []).map(toCardProduct);
    if (products.length === 0) return null;
    return (
        <ProductRail
            title={best?.meta.ranked_by === "sales" ? t("bestSellers") : t("mostViewed")}
            icon={Flame}
            products={products}
            href={routes.products.generate(undefined, { sort: "popularity" })}
            lazy
        />
    );
}
