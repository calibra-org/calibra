/**
 * The page's batched personal request (`POST /api/recs`, `docs/recommendations.md` §6.8): the
 * widgets the page holds and the seeds the browser keeps. Pure: shared by the client hook (to build
 * it) and the route handler (to clean what arrives before it is signed for the API).
 */

export type RecWidgetKey = "deals_for_you";

export interface RecsWidgetRequest {
    key: RecWidgetKey;
    /** How many items the widget's public fallback shows (the personal list must fill it). */
    count: number;
}

export interface RecsRequestBody {
    page: "home";
    widgets: RecsWidgetRequest[];
    viewed: Array<{ id: number; at: string }>;
    cart: number[];
    purchased: number[];
    /** How many of the newest viewed items the page's "recently viewed" rail shows. */
    shown_recent: number;
}

const WIDGETS = new Set<string>(["deals_for_you"]);
const LIMITS = { widgets: 6, viewed: 30, cart: 50, purchased: 100 } as const;

const ids = (value: unknown, max: number): number[] =>
    Array.isArray(value)
        ? [...new Set(value.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0))].slice(0, max)
        : [];

/** Clean a request body: closed widget keys, bounded counts and lists, valid timestamps. `null` when unusable. */
export function sanitizeRecsBody(raw: unknown): RecsRequestBody | null {
    if (typeof raw !== "object" || raw === null) return null;
    const body = raw as Record<string, unknown>;
    if (body.page !== "home") return null;
    const widgets: RecsWidgetRequest[] = [];
    for (const entry of Array.isArray(body.widgets) ? body.widgets.slice(0, LIMITS.widgets) : []) {
        const key = (entry as { key?: unknown })?.key;
        const count = Number((entry as { count?: unknown })?.count);
        if (typeof key !== "string" || !WIDGETS.has(key) || !Number.isInteger(count)) continue;
        if (widgets.some((widget) => widget.key === key)) continue;
        widgets.push({ key: key as RecWidgetKey, count: Math.min(16, Math.max(4, count)) });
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
        shown_recent: Number.isInteger(shown) ? Math.min(24, Math.max(0, shown)) : 0,
    };
}

/** Whether a guest has anything to personalize from (no seeds: the page never asks, §6.8 rule 5). */
export function hasSeeds(body: Pick<RecsRequestBody, "viewed" | "cart">): boolean {
    return body.viewed.length > 0 || body.cart.length > 0;
}
