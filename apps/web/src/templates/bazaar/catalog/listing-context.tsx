"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useTransition } from "react";

import { type CatalogParams, type CatalogSort, catalogHref } from "#/lib/catalog-query";
import { useRouter } from "#/lib/i18n/navigation";

import type { Facets, FixedParams } from "../lib/filter-model";

import type { CardStyle } from "./design-settings";

/** What every listing control reads: the URL state, the facets, and one way to change the URL. */
export interface ListingState {
    /** Locale-less page path (`/products`, `/search`, `/category/<slug>`). */
    pathname: string;
    params: CatalogParams;
    fixed: FixedParams;
    facets: Facets;
    /** Results for the current URL (the server's count). */
    total: number;
    /** The display currency label for price filters. */
    currency: string;
    /** The merchant's default sort (Composer), in effect when the URL has no `sort`; `null` = shop order. */
    defaultSort: CatalogSort | null;
    /** How the result cards render (Composer `card_style`). */
    cardStyle: CardStyle;
    /** Whether a filter/sort change is streaming in (the grid dims). */
    pending: boolean;
    /** Apply URL changes (`null` removes a param; page resets): replaces the URL in a transition. */
    navigate: (changes: Partial<Record<keyof CatalogParams, string | null>>) => void;
}

const ListingContext = createContext<ListingState | null>(null);

/** The id of the results region, so a filter change from deep in the list scrolls back to its top. */
export const RESULTS_ANCHOR = "listing-results";

/**
 * Provides the listing state to its controls (chip bar, sheets, sidebar, sort, chips, grid). The URL
 * is the source of truth: a change replaces the URL (`scroll: false`, so the page does not jump to
 * the top) inside a transition, the server renders the new first page, and `pending` dims the grid
 * meanwhile. When the shopper is scrolled past the top of the results, the view returns there.
 */
export function ListingProvider({
    pathname,
    params,
    fixed,
    facets,
    total,
    currency,
    defaultSort,
    cardStyle,
    children,
}: Omit<ListingState, "pending" | "navigate"> & { children: ReactNode }) {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const navigate = useCallback<ListingState["navigate"]>(
        (changes) => {
            const anchor = document.getElementById(RESULTS_ANCHOR);
            if (anchor && anchor.getBoundingClientRect().top < 0) {
                const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                anchor.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
            }
            startTransition(() => router.replace(catalogHref(pathname, params, changes), { scroll: false }));
        },
        [params, pathname, router],
    );
    const value = useMemo(
        () => ({ pathname, params, fixed, facets, total, currency, defaultSort, cardStyle, pending, navigate }),
        [pathname, params, fixed, facets, total, currency, defaultSort, cardStyle, pending, navigate],
    );
    return <ListingContext.Provider value={value}>{children}</ListingContext.Provider>;
}

/** The listing state; throws outside a {@link ListingProvider} (a wiring bug, not a runtime state). */
export function useListing(): ListingState {
    const value = useContext(ListingContext);
    if (!value) throw new Error("useListing() needs a <ListingProvider>");
    return value;
}
