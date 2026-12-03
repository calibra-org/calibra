import { type AttributeAxis, diffCartesian } from "#/lib/products/variations-cartesian";

import { emptyStock, type ProductDetailFormValues, type StockDraft, type VersionDraft } from "./schema";

/**
 * Pure facts the product page shows (`docs/detail-pages.md` §2): the sale schedule sentence, a
 * version's human name, stock attention, and the combinations a choice edit adds. Unit-tested; the
 * cards only format them.
 */

/** Where a sale stands now. `none` = no sale price; `ended` keeps the end date to say when. */
export type SaleSchedule =
    | { kind: "none" }
    | { kind: "always" }
    | { kind: "between"; from: string; to: string }
    | { kind: "from"; from: string }
    | { kind: "until"; to: string }
    | { kind: "ended"; to: string };

/**
 * The sale's schedule as a sentence kind: «از ۱ آذر تا ۱۰ آذر», «تا ۱۰ آذر», «از ۱ آذر»,
 * «بدون محدودیت زمانی», or «پایان یافته ۱۰ آذر» once the end has passed (P0-5: an expired or
 * one-sided sale is never hidden).
 */
export function saleSchedule(
    salePriceMinor: number | null,
    startsAt: string | null,
    endsAt: string | null,
    now: number = Date.now(),
): SaleSchedule {
    if (salePriceMinor === null) return { kind: "none" };
    const end = endsAt === null ? null : new Date(endsAt).getTime();
    if (endsAt !== null && end !== null && Number.isFinite(end) && end < now) return { kind: "ended", to: endsAt };
    if (startsAt !== null && endsAt !== null) return { kind: "between", from: startsAt, to: endsAt };
    if (startsAt !== null) return { kind: "from", from: startsAt };
    if (endsAt !== null) return { kind: "until", to: endsAt };
    return { kind: "always" };
}

/** Whether a sale price is in force now (scheduled, started and not ended). */
export function isSaleLive(schedule: SaleSchedule, startsAt: string | null, now: number = Date.now()): boolean {
    if (schedule.kind === "none" || schedule.kind === "ended") return false;
    if (startsAt === null) return true;
    const start = new Date(startsAt).getTime();
    return !Number.isFinite(start) || start <= now;
}

/** A version's name from its term names, «مشکی / ۱۲۸GB»; `null` while a term name is unknown. */
export function versionLabel(
    pins: readonly { attributeId: number; termId: number | null }[],
    termNames: Readonly<Record<number, string>>,
    attributeNames: Readonly<Record<number, string>> = {},
    anyLabel = "*",
): string | null {
    if (pins.length === 0) return null;
    const parts: string[] = [];
    for (const pin of pins) {
        if (pin.termId === null) {
            const attribute = attributeNames[pin.attributeId];
            parts.push(attribute === undefined ? anyLabel : `${attribute}: ${anyLabel}`);
            continue;
        }
        const name = termNames[pin.termId];
        if (name === undefined) return null;
        parts.push(name);
    }
    return parts.join(" / ");
}

/** How a stock row needs attention: out of stock, low, or fine. */
export type StockAttention = "out" | "low" | "ok";

/**
 * A row is «ناموجود» when it is tracked at zero with backorders off (or marked out of stock by hand),
 * «کم» when tracked at or under its threshold (the shop default when it has none).
 */
export function stockAttention(stock: StockDraft, defaultThreshold: number): StockAttention {
    if (!stock.manageStock) return stock.stockStatus === "outofstock" ? "out" : "ok";
    if (stock.quantity <= 0) return stock.backorders === "no" ? "out" : "ok";
    const threshold = stock.lowStockThreshold ?? defaultThreshold;
    return stock.quantity <= threshold ? "low" : "ok";
}

/** The versions a shopper can buy now (not archived, not draft). */
export function sellableVersions(versions: readonly VersionDraft[]): VersionDraft[] {
    return versions.filter((version) => version.status === "active");
}

/** The product's total stock and how many versions need attention (variable products). */
export function versionsStockSummary(
    versions: readonly VersionDraft[],
    defaultThreshold: number,
): { total: number; low: number; out: number; tracked: number } {
    let total = 0;
    let low = 0;
    let out = 0;
    let tracked = 0;
    for (const version of versions) {
        if (version.status === "archived") continue;
        if (version.stock.manageStock) {
            tracked += 1;
            total += version.stock.quantity;
        }
        const attention = stockAttention(version.stock, defaultThreshold);
        if (attention === "low") low += 1;
        if (attention === "out") out += 1;
    }
    return { total, low, out, tracked };
}

/** The lowest and highest regular price among the sellable versions, or `null` when none is priced. */
export function versionPriceRange(versions: readonly VersionDraft[]): { min: number; max: number } | null {
    const prices = sellableVersions(versions)
        .map((version) => version.regularPriceMinor)
        .filter((price): price is number => price !== null);
    if (prices.length === 0) return null;
    return { min: Math.min(...prices), max: Math.max(...prices) };
}

/** The axes the versions are built from: each choice used for versions with at least one value. */
export function variationAxes(links: ProductDetailFormValues["attributeLinks"]): AttributeAxis[] {
    return links
        .filter((link) => link.usedForVariation && link.termIds.length > 0)
        .map((link) => ({ attribute_id: link.attributeId, term_ids: link.termIds }));
}

/**
 * The «جدید» rows a choice edit adds: one per combination of the chosen values that no version
 * covers yet. They copy the first priced version's price so a new colour sells at the same price
 * until it is changed, and start active only when they have a price (an unpriced active version
 * would fail `version_price_required` on Save).
 */
export function missingVersions(
    links: ProductDetailFormValues["attributeLinks"],
    versions: readonly VersionDraft[],
): VersionDraft[] {
    const diff = diffCartesian(
        variationAxes(links),
        versions.map((version) => ({
            pins: version.pins.map((pin) => ({ attribute_id: pin.attributeId, term_id: pin.termId })),
        })),
    );
    const template = versions.find((version) => version.regularPriceMinor !== null && version.status !== "archived");
    const price = template?.regularPriceMinor ?? null;
    return diff.create.map((pins) => ({
        key: `new:${pins.map((pin) => `${pin.attribute_id}-${pin.term_id ?? "any"}`).join("_")}`,
        id: null,
        pins: pins.map((pin) => ({ attributeId: pin.attribute_id, termId: pin.term_id })),
        sku: null,
        regularPriceMinor: price,
        salePriceMinor: null,
        saleStartsAt: null,
        saleEndsAt: null,
        status: price === null ? "draft" : "active",
        imageMediaId: null,
        weightGrams: null,
        lengthMm: null,
        widthMm: null,
        heightMm: null,
        stock: template === undefined ? emptyStock() : { ...template.stock, quantity: 0, persisted: false },
    }));
}

/**
 * Versions whose pins no longer match any combination of the chosen values (a value was removed):
 * the choices sheet offers to archive them.
 */
export function outdatedVersions(
    links: ProductDetailFormValues["attributeLinks"],
    versions: readonly VersionDraft[],
): VersionDraft[] {
    const axes = variationAxes(links);
    if (axes.length === 0) return [];
    const diff = diffCartesian(
        axes,
        versions.map((version) => ({
            key: version.key,
            pins: version.pins.map((pin) => ({ attribute_id: pin.attributeId, term_id: pin.termId })),
        })),
    );
    const outdated = new Set(diff.outdated.map((row) => row.key));
    return versions.filter((version) => outdated.has(version.key) && version.status !== "archived");
}

/** A version's price after a bulk «تنظیم قیمت…»: set to an amount, or moved by a percentage. */
export function adjustPrice(
    current: number | null,
    change: { mode: "set"; amount: number } | { mode: "percent"; percent: number },
): number | null {
    if (change.mode === "set") return Math.max(0, Math.round(change.amount));
    if (current === null) return null;
    return Math.max(0, Math.round((current * (100 + change.percent)) / 100));
}
