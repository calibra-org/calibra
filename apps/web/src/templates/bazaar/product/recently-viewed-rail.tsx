"use client";

import { History } from "lucide-react";

import type { CardProduct } from "#/lib/client/card-product";
import { useRecentlyViewed, useRecordView } from "#/lib/client/use-recently-viewed";
import { useSession } from "#/lib/client/use-session";

import { ProductRail, type TitleAttrs } from "./product-rail";

/**
 * The "recently viewed" rail (home, product page, cart). A signed-in shopper's list comes from the
 * server (`initial`), or, on a cached page (`initial` undefined), from `GET /api/recently-viewed` once
 * the session hole says they are signed in; a guest's lives in this browser and loads after mount
 * (`useRecentlyViewed`).
 * `excludeId` leaves out the product being viewed. Renders nothing while the list is empty.
 */
export function RecentlyViewedRail({
    initial,
    excludeId = null,
    title,
    subtitle,
    href,
    titleAttrs,
    subtitleAttrs,
    className,
}: {
    /** Server list for signed-in shoppers; `null` for guests; `undefined` = decide on the client (cached pages). */
    initial: readonly CardProduct[] | null | undefined;
    excludeId?: number | null;
    title: string;
    subtitle?: string;
    /** "See all" target (the account history page), shown to signed-in shoppers only. */
    href?: string;
    /** The Composer's in-place text markers for the title / subtitle. */
    titleAttrs?: TitleAttrs;
    subtitleAttrs?: TitleAttrs;
    className?: string;
}) {
    const products = useRecentlyViewed(initial, excludeId);
    const { signedIn } = useSession();
    return (
        <ProductRail
            title={title}
            subtitle={subtitle}
            icon={History}
            products={products}
            href={(initial === undefined ? signedIn : initial !== null) ? href : undefined}
            titleAttrs={titleAttrs}
            subtitleAttrs={subtitleAttrs}
            className={className}
        />
    );
}

/** Records one product-page view (account for signed-in shoppers, this browser for guests). Renders nothing. */
export function RecordView({ productId }: { productId: number }) {
    const { signedIn, known } = useSession();
    useRecordView(productId, signedIn, known);
    return null;
}
