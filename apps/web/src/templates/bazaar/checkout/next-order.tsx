"use client";

import { useMemo, useSyncExternalStore } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { latestPurchaseIds, PURCHASES_STORAGE_KEY } from "#/lib/recs/device";
import type { RecsWidgetRequest } from "#/lib/recs/request";

import { PersonalRail, type PersonalRailCopy } from "../home/personal-rail";
import { NEXT_ORDER_COUNT } from "../lib/personal";

const NONE: readonly number[] = [];

function subscribe(onChange: () => void): () => void {
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
}

function storedPurchases(): string | null {
    try {
        return window.localStorage.getItem(PURCHASES_STORAGE_KEY);
    } catch {
        return null;
    }
}

/**
 * "For your next order" (`docs/recommendations-reference.md`, W13) on the order confirmation, below the
 * order summary: complements of what was just bought (the merchant's cross-sells, then products bought
 * together), never the purchase itself. The products come from the order's lines for a signed-in shopper
 * and from the device's newest purchase for a guest (the page cannot read a guest's order); with too few
 * complements the shopper's views lead ("Related to items you viewed"), else the best sellers stay.
 */
export function NextOrderRail({
    fallback,
    fallbackTitle,
    fallbackHref,
    orderProductIds = NONE,
    copy,
    enabled = true,
}: {
    fallback: readonly CardProduct[];
    fallbackTitle: string;
    fallbackHref: string;
    /** The order's products when the page knows them; else the device's newest purchase (every checkout records it). */
    orderProductIds?: readonly number[];
    copy: PersonalRailCopy;
    /** `false` on a shop without live personal recommendations: the public list, no request. */
    enabled?: boolean;
}) {
    const raw = useSyncExternalStore(subscribe, storedPurchases, () => null);
    const widgets = useMemo<RecsWidgetRequest[]>(() => {
        const anchors = orderProductIds.length > 0 ? [...orderProductIds] : latestPurchaseIds(raw);
        return [
            { key: "next_order", count: NEXT_ORDER_COUNT, ...(anchors.length > 0 ? { anchor_ids: anchors.slice(0, 20) } : {}) },
        ];
    }, [orderProductIds, raw]);
    return (
        <PersonalRail
            fallback={fallback}
            fallbackTitle={fallbackTitle}
            fallbackHref={fallbackHref}
            variant="plain"
            copy={copy}
            widgets={widgets}
            shownRecent={0}
            widgetKey="next_order"
            page="checkout_success"
            enabled={enabled}
        />
    );
}
