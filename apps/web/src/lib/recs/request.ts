/**
 * The page's batched personal request (`POST /api/recs`, `docs/recommendations.md` §6.8): the
 * widgets the page holds and the seeds the browser keeps. Pure: shared by the client hook (to build
 * it) and the route handler (to clean what arrives before it is signed for the API).
 */

/** The personal widgets a page may ask for: the deals band (W8), Related to items you viewed (W9), the offer cards (W5/W6/W8 card). */
export type RecWidgetKey = "deals_for_you" | "related_viewed" | "offer_cards";

export interface RecsWidgetRequest {
    key: RecWidgetKey;
    /** How many items (cards, for `offer_cards`) the widget's public fallback shows (the personal list must fill it). */
    count: number;
    /** `offer_cards`: may the first card be "Keep shopping for" (the Composer switch, default on). */
    keep_shopping?: boolean;
    /** `offer_cards`: may one card be "Deals for you" (the Composer switch, default on). */
    deals_card?: boolean;
}

export interface RecsRequestBody {
    page: "home";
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
};

const LIMITS = { widgets: 6, viewed: 30, cart: 50, purchased: 100, hidden: 100 } as const;

const ids = (value: unknown, max: number): number[] =>
    Array.isArray(value)
        ? [...new Set(value.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0))].slice(0, max)
        : [];

/** A widget request with its count clamped to the widget's bounds, or `null` for an unknown key. */
export function cleanWidget(entry: unknown): RecsWidgetRequest | null {
    const raw = (entry ?? {}) as { key?: unknown; count?: unknown; keep_shopping?: unknown; deals_card?: unknown };
    if (typeof raw.key !== "string" || !Object.hasOwn(WIDGET_BOUNDS, raw.key)) return null;
    const key = raw.key as RecWidgetKey;
    const count = Number(raw.count);
    if (!Number.isInteger(count)) return null;
    const bounds = WIDGET_BOUNDS[key];
    const widget: RecsWidgetRequest = { key, count: Math.min(bounds.max, Math.max(bounds.min, count)) };
    if (key === "offer_cards") {
        if (raw.keep_shopping === false) widget.keep_shopping = false;
        if (raw.deals_card === false) widget.deals_card = false;
    }
    return widget;
}

/** Clean a request body: closed widget keys, bounded counts and lists, valid timestamps. `null` when unusable. */
export function sanitizeRecsBody(raw: unknown): RecsRequestBody | null {
    if (typeof raw !== "object" || raw === null) return null;
    const body = raw as Record<string, unknown>;
    if (body.page !== "home") return null;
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
        page: "home",
        widgets,
        viewed,
        cart: ids(body.cart, LIMITS.cart),
        purchased: ids(body.purchased, LIMITS.purchased),
        not_interested: ids(body.not_interested, LIMITS.hidden),
        shown_recent: Number.isInteger(shown) ? Math.min(24, Math.max(0, shown)) : 0,
    };
}

/** Whether a guest has anything to personalize from (no seeds: the page never asks, §6.8 rule 5). */
export function hasSeeds(body: Pick<RecsRequestBody, "viewed" | "cart">): boolean {
    return body.viewed.length > 0 || body.cart.length > 0;
}
