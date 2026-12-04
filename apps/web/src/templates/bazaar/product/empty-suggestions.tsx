"use client";

import { Flame, Sparkles } from "lucide-react";

import { useProductList } from "#/lib/client/use-infinite-products";
import { routes } from "#/lib/routes";

import { ProductRail } from "./product-rail";

const BEST = { sort: "popularity" } as const;
const NEWEST = { sort: "newest" } as const;
const LIMIT = 8;

/**
 * Suggestions under an empty wishlist or an empty history (`docs/recommendations-reference.md`, W14): the
 * shop's best sellers, else its new arrivals, each under its own honest title. Public lists, loaded
 * on the client (the account pages are personal holes); nothing about the shopper is sent.
 */
export function EmptySuggestions({ bestTitle, newestTitle }: { bestTitle: string; newestTitle: string }) {
    const best = useProductList(BEST, { limit: LIMIT });
    const newest = useProductList(NEWEST, { limit: LIMIT, enabled: !best.isLoading && best.products.length === 0 });
    if (best.products.length > 0) {
        return (
            <ProductRail
                title={bestTitle}
                icon={Flame}
                products={best.products}
                href={routes.products.generate(undefined, { sort: "popularity" })}
                lazy
            />
        );
    }
    if (newest.products.length === 0) return null;
    return (
        <ProductRail
            title={newestTitle}
            icon={Sparkles}
            products={newest.products}
            href={routes.products.generate(undefined, { sort: "newest" })}
            lazy
        />
    );
}
