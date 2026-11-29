"use client";

import { History } from "lucide-react";
import { useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import { useRecentlyViewed, useRecordView } from "#/lib/client/use-recently-viewed";

import { ProductRail } from "../product/product-rail";

/**
 * Records this product view and shows the shopper's other recently viewed products as a rail
 * (server list for signed-in shoppers, this browser's list for guests). Nothing renders while the
 * list is empty.
 */
export function RecentlyViewedRail({
    productId,
    signedIn,
    initial,
    className,
}: {
    productId: number;
    signedIn: boolean;
    initial: CardProduct[] | null;
    className?: string;
}) {
    const t = useTranslations("recent");
    useRecordView(productId, signedIn);
    const products = useRecentlyViewed({ initial, excludeId: productId });
    return (
        <ProductRail
            title={t("title")}
            icon={History}
            products={products}
            href={signedIn ? "/account/recently-viewed" : undefined}
            className={className}
        />
    );
}
