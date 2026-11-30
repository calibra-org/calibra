"use client";

import { History } from "lucide-react";

import type { CardProduct } from "#/lib/client/card-product";
import { useRecentlyViewed, useRecordView } from "#/lib/client/use-recently-viewed";

import { ProductRail } from "./product-rail";

/**
 * The "recently viewed" rail (home, product page, cart). A signed-in shopper's list comes from the
 * server (`initial`); a guest's lives in this browser and loads after mount (`useRecentlyViewed`).
 * `excludeId` leaves out the product being viewed. Renders nothing while the list is empty.
 */
export function RecentlyViewedRail({
    initial,
    excludeId = null,
    title,
    subtitle,
    href,
    now,
    className,
}: {
    /** Server list for signed-in shoppers; `null` for guests. */
    initial: readonly CardProduct[] | null;
    excludeId?: number | null;
    title: string;
    subtitle?: string;
    /** "See all" target (the account history page), shown to signed-in shoppers only. */
    href?: string;
    now?: number;
    className?: string;
}) {
    const products = useRecentlyViewed(initial, excludeId);
    return (
        <ProductRail
            title={title}
            subtitle={subtitle}
            icon={History}
            products={products}
            href={initial !== null ? href : undefined}
            now={now}
            className={className}
        />
    );
}

/** Records one product-page view (account for signed-in shoppers, this browser for guests). Renders nothing. */
export function RecordView({ productId, signedIn }: { productId: number; signedIn: boolean }) {
    useRecordView(productId, signedIn);
    return null;
}
