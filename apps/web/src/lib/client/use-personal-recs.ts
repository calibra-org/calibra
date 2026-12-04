"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { RECENT_STORAGE_KEY, parseRecent } from "#/lib/recently-viewed";
import { controlsSnapshot, parseHidden, personalOn, readPurchases, subscribeControls } from "#/lib/recs/device";
import { hasSeeds, type RecsPage, type RecsRequestBody, type RecsWidgetRequest } from "#/lib/recs/request";

import { bffUrl } from "./bff";
import type { CardProduct } from "./card-product";
import { useCart } from "./use-cart";
import { useSession } from "./use-session";

/** One recommended card with why it is there (the API's reasons). */
export interface PersonalItem {
    product: CardProduct;
    reasons: Array<"price_drop" | "viewed" | "in_category" | "related" | "on_sale" | "trending" | "new" | "complement">;
    category_id: number | null;
}

/** A category a personal card names or links to (localized by the API). */
export interface PersonalCategory {
    id: number;
    name: string;
    slug: string | null;
}

/** One personal 2×2 offer card (keep shopping, picks with product or sub-category tiles, deals, a price band). */
export interface PersonalCard {
    kind: "keep_shopping" | "picks" | "deals" | "price_band";
    /** `price_band` only: the threshold in Rial minor units (every tile is at or under it). */
    price_max?: number | null;
    category: PersonalCategory | null;
    /** The merchant's headline for this category's picks card (`null`: the default title). */
    headline?: string | null;
    items: PersonalItem[];
    categories: Array<{ category: PersonalCategory; product: CardProduct }>;
}

export interface PersonalWidget {
    key: RecsWidgetRequest["key"];
    personal: boolean;
    source: "personal" | "fallback";
    items: PersonalItem[];
    /** `offer_cards` only. */
    cards?: PersonalCard[];
    /** `related_viewed` only: the one view behind the list ("Because you viewed X"). */
    seed?: { id: number; name: string | null } | null;
    /** `popular_in_categories` only: the one or two categories the list draws from. */
    categories?: PersonalCategory[];
    /** `category_shortcuts` only: child categories, then brands. */
    chips?: Array<{ kind: "category" | "brand"; id: number; name: string; slug: string | null; count: number }>;
    /** `next_order` only: complements of the purchase, or related to the shopper's views. */
    basis?: "purchase" | "views";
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

/**
 * The device's recommendation controls (§8.2, D8): the personalization switch and the "not
 * interested" list, live across tabs. Server render: on, nothing hidden.
 */
export function useRecsControls(): { on: boolean; hidden: ReadonlySet<number> } {
    const snapshot = useSyncExternalStore(subscribeControls, controlsSnapshot, () => "|");
    return useMemo(() => {
        const [personal = "", hidden = ""] = snapshot.split("|");
        return { on: personalOn(personal || null), hidden: new Set(parseHidden(hidden || null)) };
    }, [snapshot]);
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
 * page's widgets and the seeds, cached for the visit. Every island of a page passes the SAME widget
 * list (built once on the server from the published design), so React Query sends one POST and each
 * island reads its own widget. Who never asks: a guest with no seeds (first visit), a crawler (the
 * BFF answers empty), a device that switched personal recommendations off, and the Composer's canvas
 * (`enabled: false`). A signed-in shopper always asks once the session hole lands: their history
 * lives on the account. The device's "not interested" list rides the body (never a seed, never shown).
 *
 * `settled` is true once the answer (or the decision not to ask) is known, so a slot can stop
 * reserving its skeleton.
 */
const noopSubscribe = () => () => {};
const isClient = () => true;
const isServer = () => false;

export function usePersonalRecs(
    widgets: readonly RecsWidgetRequest[],
    options: { shownRecent?: number; enabled?: boolean; page?: RecsPage } = {},
): { data: PersonalRecs | null; settled: boolean } {
    const locale = useLocale();
    const { signedIn, known } = useSession();
    const { cart } = useCart();
    const raw = useSyncExternalStore(subscribe, storedList, () => null);
    const controls = useRecsControls();
    const cartIds = useMemo(() => [...new Set((cart?.items ?? []).map((line) => line.product_id))].sort((a, b) => a - b), [cart]);
    const viewed = useMemo(
        () => (signedIn ? [] : parseRecent(raw).map((entry) => ({ id: entry.id, at: entry.at }))),
        [raw, signedIn],
    );
    const wanted =
        (options.enabled ?? true) &&
        controls.on &&
        known &&
        widgets.length > 0 &&
        (signedIn ||
            hasSeeds({ viewed, cart: cartIds, anchors: widgets.reduce((n, widget) => n + (widget.anchor_ids?.length ?? 0), 0) }));
    /**
     * The seeds are read when the request starts, not part of its key: an add to cart on this page
     * must not reorder the band under the shopper's finger (the next visit to the page asks again).
     */
    const seeds = useRef({ viewed, cart: cartIds, hidden: [...controls.hidden] });
    useEffect(() => {
        seeds.current = { viewed, cart: cartIds, hidden: [...controls.hidden] };
    }, [viewed, cartIds, controls.hidden]);
    const shownRecent = options.shownRecent ?? 0;
    const page = options.page ?? "home";
    const query = useQuery({
        queryKey: ["recs", "personal", page, locale, signedIn, widgets, shownRecent],
        queryFn: ({ signal }) => {
            const body: RecsRequestBody = {
                page,
                widgets: [...widgets],
                viewed: seeds.current.viewed,
                cart: seeds.current.cart,
                purchased: signedIn ? [] : readPurchases(new Date()).map((entry) => entry.id),
                not_interested: seeds.current.hidden,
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
    /**
     * The server renders the slot unsettled (no session, no device lists), and React reads the server
     * snapshots while it hydrates, but the session seeded into the query cache is already known on the
     * client's first render: deciding before hydration ends made the slot's `data-recs-slot` differ from
     * the server HTML. Until hydrated, report what the server rendered; the canvas (`enabled: false`) is
     * settled on both sides.
     */
    const hydrated = useSyncExternalStore(noopSubscribe, isClient, isServer);
    const settled = (options.enabled ?? true) === false || (hydrated && (!controls.on || (known && !wanted) || query.isFetched));
    return { data: wanted ? (query.data ?? null) : null, settled };
}
