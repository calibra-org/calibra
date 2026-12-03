"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { RECENT_STORAGE_KEY, parseRecent } from "#/lib/recently-viewed";
import { readPurchases } from "#/lib/recs/device";
import { hasSeeds, type RecsRequestBody, type RecsWidgetRequest } from "#/lib/recs/request";

import { bffUrl } from "./bff";
import type { CardProduct } from "./card-product";
import { useCart } from "./use-cart";
import { useSession } from "./use-session";

/** One recommended card with why it is there (the API's reasons). */
export interface PersonalItem {
    product: CardProduct;
    reasons: Array<"price_drop" | "viewed" | "in_category" | "on_sale">;
    category_id: number | null;
}

export interface PersonalWidget {
    key: RecsWidgetRequest["key"];
    personal: boolean;
    source: "personal" | "fallback";
    items: PersonalItem[];
}

/** `POST /api/recs`'s answer, or `null` (no shop, a crawler, a slow API: keep the fallback). */
export interface PersonalRecs {
    request_id: string;
    active: boolean;
    variant: "treatment" | "holdout" | null;
    analyzed: boolean;
    eligible: boolean;
    widgets: PersonalWidget[];
}

function subscribe(onChange: () => void): () => void {
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
}

function storedList(): string | null {
    try {
        return window.localStorage.getItem(RECENT_STORAGE_KEY);
    } catch {
        return null;
    }
}

async function postRecs(locale: string, body: RecsRequestBody, signal: AbortSignal): Promise<PersonalRecs | null> {
    const response = await fetch(bffUrl("/api/recs", locale), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        credentials: "same-origin",
        signal,
    });
    if (!response.ok) return null;
    return ((await response.json()) as { data: PersonalRecs | null }).data;
}

/**
 * The page's personal widgets in ONE request (`docs/recommendations.md` §6.8, D9), keyed by the
 * page's widgets and the seeds, cached for the visit. Who never asks: a guest with no seeds (first
 * visit), a crawler (the BFF answers empty) and the Composer's canvas (`enabled: false`). A
 * signed-in shopper always asks once the session hole lands: their history lives on the account.
 *
 * `settled` is true once the answer (or the decision not to ask) is known, so a slot can stop
 * reserving its skeleton.
 */
export function usePersonalRecs(
    widgets: readonly RecsWidgetRequest[],
    options: { shownRecent?: number; enabled?: boolean } = {},
): { data: PersonalRecs | null; settled: boolean } {
    const locale = useLocale();
    const { signedIn, known } = useSession();
    const { cart } = useCart();
    const raw = useSyncExternalStore(subscribe, storedList, () => null);
    const cartIds = useMemo(() => [...new Set((cart?.items ?? []).map((line) => line.product_id))].sort((a, b) => a - b), [cart]);
    const viewed = useMemo(
        () => (signedIn ? [] : parseRecent(raw).map((entry) => ({ id: entry.id, at: entry.at }))),
        [raw, signedIn],
    );
    const wanted = (options.enabled ?? true) && known && widgets.length > 0 && (signedIn || hasSeeds({ viewed, cart: cartIds }));
    /**
     * The seeds are read when the request starts, not part of its key: an add to cart on this page
     * must not reorder the band under the shopper's finger (the next visit to the page asks again).
     */
    const seeds = useRef({ viewed, cart: cartIds });
    useEffect(() => {
        seeds.current = { viewed, cart: cartIds };
    }, [viewed, cartIds]);
    const shownRecent = options.shownRecent ?? 0;
    const query = useQuery({
        queryKey: ["recs", "personal", locale, signedIn, widgets, shownRecent],
        queryFn: ({ signal }) => {
            const body: RecsRequestBody = {
                page: "home",
                widgets: [...widgets],
                viewed: seeds.current.viewed,
                cart: seeds.current.cart,
                purchased: signedIn ? [] : readPurchases(new Date()).map((entry) => entry.id),
                shown_recent: shownRecent,
            };
            return postRecs(locale, body, signal).catch(() => null);
        },
        enabled: wanted,
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        retry: false,
        refetchOnWindowFocus: false,
    });
    const settled = (options.enabled ?? true) === false || (known && !wanted) || query.isFetched;
    return { data: wanted ? (query.data ?? null) : null, settled };
}
