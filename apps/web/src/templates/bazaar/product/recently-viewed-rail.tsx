"use client";

import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useLocale } from "next-intl";
import { useEffect } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { keys } from "#/lib/client/keys";
import { useHydrated } from "#/lib/client/use-hydrated";
import { useRecentlyViewed, useRecordView } from "#/lib/client/use-recently-viewed";
import { useSession } from "#/lib/client/use-session";
import { readRecent, recentIds } from "#/lib/recently-viewed";

import { cn } from "../lib/cn";
import { RECENT_RAIL_KEY, rememberHint } from "../shell/shopper-hint";

import { ProductRail, type TitleAttrs } from "./product-rail";
import { ProductRailSkeleton } from "./skeletons";

/**
 * Whether the rail's list is still on its way: the session has not streamed in yet, or the read it
 * leads to (the account's list, or the cards of this browser's list) has not answered. `"sure"` means
 * there are products to come; `"maybe"` that only the browser's hint can tell. Observes the queries
 * `useRecentlyViewed` runs; it never starts one.
 */
function useRecentPending(
    initial: readonly CardProduct[] | null | undefined,
    excludeId: number | null,
): false | "maybe" | "sure" {
    const locale = useLocale();
    const hydrated = useHydrated();
    const { signedIn, known } = useSession();
    const decided = initial === undefined ? known : hydrated;
    const fromAccount = initial === undefined && signedIn;
    const ids = decided && !fromAccount && !Array.isArray(initial) ? recentIds(readRecent(), excludeId) : [];
    const { isPending } = useQuery<CardProduct[] | null>({
        queryKey: fromAccount ? keys.accountRecentlyViewed(locale) : keys.recentlyViewed(ids, locale),
        queryFn: () => null,
        enabled: false,
    });
    if (Array.isArray(initial)) return false;
    if (!decided) return "maybe";
    if (!isPending) return false;
    if (fromAccount) return "maybe";
    return ids.length > 0 ? "sure" : false;
}

/**
 * The "recently viewed" rail (home, product page, cart). A signed-in shopper's list comes from the
 * server (`initial`), or, on a cached page (`initial` undefined), from `GET /api/recently-viewed` once
 * the session hole says they are signed in; a guest's lives in this browser and loads after mount
 * (`useRecentlyViewed`).
 * `excludeId` leaves out the product being viewed. Renders nothing while the list is empty.
 *
 * The list arrives after the page, so a browser that is expected to have one (`<html data-viewed>`,
 * set before first paint) holds the rail's exact place meanwhile, with its real title: the sections
 * below never move. Everyone else sees nothing, as before.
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
    const pending = useRecentPending(initial, excludeId);
    const filled = products.length > 0;
    useEffect(() => {
        if (!pending && !Array.isArray(initial)) rememberHint(RECENT_RAIL_KEY, filled);
    }, [pending, filled, initial]);
    if (pending && !filled) {
        return (
            <ProductRailSkeleton
                title={title}
                subtitle={subtitle}
                icon={History}
                className={cn(pending === "maybe" && "hidden in-data-viewed:flex", className)}
            />
        );
    }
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
