import { DateTime } from "luxon";

/**
 * Pure deal rules shared by the price resolver, the cart, the order reservation and every
 * transformer. A deal is live inside `[startsAt, endsAt)` while it is active and its cap (if any)
 * is not used up; once the cap is reached the product goes straight back to its sale / regular
 * price. Nothing here touches the database except {@link preloadDeals}, which only shapes a query.
 */

/** The slice of a `deals` row the rules read (a `Deal` model satisfies it). */
export interface DealLike {
    id: bigint | number;
    productId: bigint | number;
    variationId: bigint | number | null;
    dealPrice: bigint | number;
    startsAt: DateTime;
    endsAt: DateTime;
    quantityCap: number | null;
    quantitySold: number;
    perOrderLimit: number | null;
    isActive: boolean;
}

export type DealStatus = "inactive" | "scheduled" | "live" | "sold_out" | "ended";

export const DEAL_STATUSES: readonly DealStatus[] = ["live", "scheduled", "sold_out", "ended", "inactive"];

/**
 * Where a deal stands at `now`. Precedence: switched off → over (the window closed) → sold out →
 * not started yet → live. `endsAt` is exclusive, `startsAt` inclusive.
 */
export function dealStatus(deal: DealLike, now: DateTime = DateTime.utc()): DealStatus {
    if (!deal.isActive) return "inactive";
    if (now.toMillis() >= deal.endsAt.toMillis()) return "ended";
    if (deal.quantityCap !== null && deal.quantitySold >= deal.quantityCap) return "sold_out";
    if (now.toMillis() < deal.startsAt.toMillis()) return "scheduled";
    return "live";
}

export function isDealLive(deal: DealLike, now: DateTime = DateTime.utc()): boolean {
    return dealStatus(deal, now) === "live";
}

/** Units still available at the deal price, `null` when the deal is uncapped. */
export function dealRemaining(deal: DealLike): number | null {
    if (deal.quantityCap === null) return null;
    return Math.max(0, deal.quantityCap - deal.quantitySold);
}

/** Whole percent of the cap already sold (floored, 0–100), `null` when uncapped. */
export function dealSoldPercent(deal: DealLike): number | null {
    if (deal.quantityCap === null || deal.quantityCap <= 0) return null;
    return Math.min(100, Math.floor((deal.quantitySold * 100) / deal.quantityCap));
}

/**
 * Which deal prices a target.
 *
 * - `variationId` a number: that variation's own live deal, else the product-wide one
 *   (`variationId` null on the deal) — a variation deal beats the product-wide deal.
 * - `null`: a simple product line — only the product-wide deal.
 * - `"any"`: the product's headline deal for cards and lists — the product-wide deal, else the
 *   cheapest live variation deal.
 */
export function pickDeal(
    deals: readonly DealLike[] | null | undefined,
    variationId: number | null | "any",
    now: DateTime = DateTime.utc(),
): DealLike | null {
    if (!deals || deals.length === 0) return null;
    const live = deals.filter((deal) => isDealLive(deal, now));
    if (live.length === 0) return null;
    const productWide = live.filter((deal) => deal.variationId === null).sort(byPriceThenId)[0] ?? null;
    if (variationId === null) return productWide;
    if (variationId === "any") {
        if (productWide) return productWide;
        return live.slice().sort(byPriceThenId)[0] ?? null;
    }
    const own = live
        .filter((deal) => deal.variationId !== null && Number(deal.variationId) === variationId)
        .sort(byPriceThenId)[0];
    return own ?? productWide;
}

function byPriceThenId(a: DealLike, b: DealLike): number {
    return Number(a.dealPrice) - Number(b.dealPrice) || Number(a.id) - Number(b.id);
}

/**
 * Constrains a `deals` preload to the rows that can still matter for pricing: switched on, window
 * not over, cap not used up. Scheduled deals are kept so a cached payload whose TTL crosses the
 * start still prices correctly (the resolver re-checks the window at read time).
 */
export function preloadDeals(query: object): void {
    const builder = query as unknown as {
        where: (column: string, operatorOrValue: unknown, value?: unknown) => typeof builder;
        whereRaw: (sql: string) => typeof builder;
        orderBy: (column: string, direction?: "asc" | "desc") => typeof builder;
    };
    builder
        .where("is_active", true)
        .where("ends_at", ">", DateTime.utc().toISO())
        .whereRaw("(quantity_cap IS NULL OR quantity_sold < quantity_cap)")
        .orderBy("position", "asc")
        .orderBy("id", "asc");
}

/**
 * The next instant any of `deals` starts or ends after `now`, so a cached payload can expire
 * exactly when a deal flips. `null` when nothing is scheduled to change.
 */
export function nextDealBoundary(deals: readonly DealLike[], now: DateTime = DateTime.utc()): DateTime | null {
    let next: DateTime | null = null;
    for (const deal of deals) {
        for (const edge of [deal.startsAt, deal.endsAt]) {
            if (edge.toMillis() > now.toMillis() && (next === null || edge.toMillis() < next.toMillis())) next = edge;
        }
    }
    return next;
}

/** The public `deal` block of a product / variation payload; `null` when no deal is live. */
export interface DealPayload {
    id: number;
    variation_id: number | null;
    price: number;
    starts_at: string;
    ends_at: string;
    quantity_cap: number | null;
    sold_percent: number | null;
    remaining: number | null;
    per_order_limit: number | null;
}

export function dealPayload(deal: DealLike | null): DealPayload | null {
    if (!deal) return null;
    return {
        id: Number(deal.id),
        variation_id: deal.variationId === null ? null : Number(deal.variationId),
        price: Number(deal.dealPrice),
        starts_at: deal.startsAt.toUTC().toISO()!,
        ends_at: deal.endsAt.toUTC().toISO()!,
        quantity_cap: deal.quantityCap,
        sold_percent: dealSoldPercent(deal),
        remaining: dealRemaining(deal),
        per_order_limit: deal.perOrderLimit,
    };
}

/**
 * A deal price `percent` whole percent below `regular` (Rial minor units), rounded **down** to a
 * price a shop would print: whole 1,000 Toman (10,000 Rial) from 100,000 Toman up, whole 100 Toman
 * below that. Never below one rounding step; `null` when it would not be cheaper than `regular`.
 */
export function percentOffPrice(regular: number, percent: number): number | null {
    if (!Number.isFinite(regular) || regular <= 0 || percent <= 0 || percent >= 100) return null;
    const raw = (regular * (100 - percent)) / 100;
    const step = regular >= 1_000_000 ? 10_000 : 1_000;
    const rounded = Math.max(step, Math.floor(raw / step) * step);
    return rounded < regular ? rounded : null;
}

/** Whole-percent discount of `price` against `regular` (floored), `0` when not cheaper. */
export function discountPercent(regular: number | null, price: number | null): number {
    if (regular === null || price === null || regular <= 0 || price >= regular) return 0;
    return Math.floor(((regular - price) * 100) / regular);
}
