import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { toCardProduct } from "#/lib/client/card-product";
import { getShopProfile, listProducts } from "#/lib/data";
import { loadCheckoutSuccess, type SuccessQuery } from "#/lib/page-models/checkout";
import { NEXT_ORDER_COUNT } from "#/templates/bazaar/lib/personal";
import { CheckoutSuccessView } from "#/templates/bazaar/views/checkout-result";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("result");
    return { title: t("successTitle"), robots: { index: false } };
}

/**
 * `/checkout/success` (bazaar): where the gateway or an offline method lands the shopper; the shared
 * success model into the result view, plus the shop's best sellers (the public fallback of "For your
 * next order", W13).
 */
export default async function CheckoutSuccessPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<SuccessQuery>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const [model, best, shop] = await Promise.all([
        loadCheckoutSuccess(query),
        listProducts({ sort: "popularity", limit: NEXT_ORDER_COUNT, fields: "card" }).catch(() => null),
        getShopProfile(),
    ]);
    return (
        <CheckoutSuccessView
            model={model}
            recsActive={shop.recs_active === true}
            nextOrder={{
                fallback: (best?.data ?? []).map(toCardProduct),
                rankedBy: best?.meta.ranked_by === "sales" ? "sales" : "engagement",
            }}
        />
    );
}
