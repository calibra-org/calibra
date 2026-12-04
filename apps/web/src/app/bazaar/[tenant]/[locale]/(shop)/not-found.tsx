import { Flame } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { toCardProduct } from "#/lib/client/card-product";
import { listProducts } from "#/lib/data";
import { routes } from "#/lib/routes";
import { ProductRail } from "#/templates/bazaar/product/product-rail";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { NotFoundView } from "#/templates/bazaar/views/system";

/**
 * 404 inside the shop chrome (unknown route, product, category, order), with category chips and the
 * shop's best sellers (W14: never a dead end; public and cached, the same for every shopper).
 */
export default async function ShopNotFound() {
    const [{ tree }, best, t] = await Promise.all([
        getBazaarShell(),
        listProducts({ sort: "popularity", limit: 12, fields: "card" }).catch(() => null),
        getTranslations("bazaar.home"),
    ]);
    const products = (best?.data ?? []).map(toCardProduct);
    return (
        <NotFoundView
            tree={tree}
            after={
                products.length > 0 ? (
                    <ProductRail
                        title={best?.meta.ranked_by === "sales" ? t("bestSellers") : t("mostViewed")}
                        icon={Flame}
                        products={products}
                        href={routes.products.generate(undefined, { sort: "popularity" })}
                        lazy
                    />
                ) : null
            }
        />
    );
}
