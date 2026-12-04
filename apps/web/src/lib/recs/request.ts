/**
 * The page's batched personal request (`POST /api/recs`, `docs/recommendations.md` §6.8): the
 * widgets the page holds and the seeds the browser keeps. Pure: shared by the client hook (to build
 * it) and the route handler (to clean what arrives before it is signed for the API).
 */

/**
 * The personal widgets a page may ask for: the deals band (W8), Related to items you viewed (W9), the
 * offer cards (W5/W6/W7/W8 card); Phase 2: Popular in your categories (W10), Picked for you (W11), a
 * category page's shortcuts (W19) and For your next order (W13, the order confirmation).
 */
export type RecWidgetKey =
    | "deals_for_you"
    | "related_viewed"
    | "offer_cards"
    | "popular_in_categories"
    | "picked_for_you"
    | "category_shortcuts"
    | "next_order";

/** The pages that send the batched request. */
export type RecsPage = "home" | "category" | "checkout_success";
const PAGES: readonly RecsPage[] = ["home", "category", "checkout_success"];

export interface RecsWidgetRequest {
    key: RecWidgetKey;
    /** How many items (cards, for `offer_cards`) the widget's public fallback shows (the personal list must fill it). */
    count: number;
    /** `offer_cards`: may the first card be "Keep shopping for" (the Composer switch, default on). */
    keep_shopping?: boolean;
    /** `offer_cards`: may one card be "Deals for you" (the Composer switch, default on). */
    deals_card?: boolean;
    /** `offer_cards`: may one card be "{category} under {price}" (the Composer switch, default on). */
    price_band?: boolean;
    /** `category_shortcuts`: the listing's category. */
    category_id?: number;
    /** `next_order`: the products just bought (the device's newest purchase, or the order's lines). */
    anchor_ids?: number[];
}

export interface RecsRequestBody {
    page: RecsPage;
    widgets: RecsWidgetRequest[];
    viewed: Array<{ id: number; at: string }>;
    cart: number[];
    purchased: number[];
    /** The device's "not interested" list: never a seed, never shown. */
    not_interested: number[];
    /** How many of the newest viewed items the page's "recently viewed" rail shows. */
    shown_recent: number;
}

/** Each widget's count bounds (the API clamps to the same). */
export const WIDGET_BOUNDS: Record<RecWidgetKey, { min: number; max: number }> = {
    deals_for_you: { min: 4, max: 16 },
    related_viewed: { min: 6, max: 24 },
    offer_cards: { min: 1, max: 4 },
    popular_in_categories: { min: 6, max: 24 },
    picked_for_you: { min: 8, max: 24 },
    category_shortcuts: { min: 1, max: 4 },
    next_order: { min: 4, max: 12 },
};

const LIMITS = { widgets: 6, viewed: 30, cart: 50, purchased: 100, hidden: 100, anchors: 20 } as const;

const ids = (value: unknown, max: number): number[] =>
    Array.isArray(value)
        ? [...new Set(value.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0))].slice(0, max)
        : [];

/** A widget request with its count clamped to the widget's bounds, or `null` for an unknown key. */
export function cleanWidget(entry: unknown): RecsWidgetRequest | null {
    const raw = (entry ?? {}) as {
        key?: unknown;
        count?: unknown;
        keep_shopping?: unknown;
        deals_card?: unknown;
        price_band?: unknown;
        category_id?: unknown;
        anchor_ids?: unknown;
    };
    if (typeof raw.key !== "string" || !Object.hasOwn(WIDGET_BOUNDS, raw.key)) return null;
    const key = raw.key as RecWidgetKey;
    const count = Number(raw.count);
    if (!Number.isInteger(count)) return null;
    const bounds = WIDGET_BOUNDS[key];
    const widget: RecsWidgetRequest = { key, count: Math.min(bounds.max, Math.max(bounds.min, count)) };
    if (key === "offer_cards") {
        if (raw.keep_shopping === false) widget.keep_shopping = false;
        if (raw.deals_card === false) widget.deals_card = false;
        if (raw.price_band === false) widget.price_band = false;
    }
    if (key === "category_shortcuts") {
        const category = Number(raw.category_id);
        if (!Number.isInteger(category) || category <= 0) return null;
        widget.category_id = category;
    }
    if (key === "next_order") {
        const anchors = ids(raw.anchor_ids, LIMITS.anchors);
        if (anchors.length > 0) widget.anchor_ids = anchors;
    }
    return widget;
}

/** Clean a request body: closed widget keys, bounded counts and lists, valid timestamps. `null` when unusable. */
export function sanitizeRecsBody(raw: unknown): RecsRequestBody | null {
    if (typeof raw !== "object" || raw === null) return null;
    const body = raw as Record<string, unknown>;
    if (typeof body.page !== "string" || !(PAGES as readonly string[]).includes(body.page)) return null;
    const widgets: RecsWidgetRequest[] = [];
    for (const entry of Array.isArray(body.widgets) ? body.widgets.slice(0, LIMITS.widgets) : []) {
        const widget = cleanWidget(entry);
        if (!widget || widgets.some((other) => other.key === widget.key)) continue;
        widgets.push(widget);
    }
    if (widgets.length === 0) return null;
    const viewed: RecsRequestBody["viewed"] = [];
    const seen = new Set<number>();
    for (const entry of Array.isArray(body.viewed) ? body.viewed : []) {
        const id = Number((entry as { id?: unknown })?.id);
        const at = String((entry as { at?: unknown })?.at ?? "");
        const time = Date.parse(at);
        if (!Number.isInteger(id) || id <= 0 || seen.has(id) || Number.isNaN(time)) continue;
        seen.add(id);
        viewed.push({ id, at: new Date(time).toISOString() });
        if (viewed.length >= LIMITS.viewed) break;
    }
    const shown = Number(body.shown_recent);
    return {
        page: body.page as RecsPage,
        widgets,
        viewed,
        cart: ids(body.cart, LIMITS.cart),
        purchased: ids(body.purchased, LIMITS.purchased),
        not_interested: ids(body.not_interested, LIMITS.hidden),
        shown_recent: Number.isInteger(shown) ? Math.min(24, Math.max(0, shown)) : 0,
    };
}

/**
 * Whether a guest has anything to personalize from (no seeds: the page never asks, §6.8 rule 5). The
 * order confirmation's just-bought products count as seeds for "For your next order".
 */
export function hasSeeds(body: Pick<RecsRequestBody, "viewed" | "cart"> & { anchors?: number }): boolean {
    return body.viewed.length > 0 || body.cart.length > 0 || (body.anchors ?? 0) > 0;
}
