import type { PersonalCard, PersonalRecs } from "#/lib/client/use-personal-recs";
import type { RecsWidgetRequest } from "#/lib/recs/request";

import { settingCount } from "./home";

/**
 * The home's personal sections (`docs/recommendations.md` §6.8 rule 4, D9), pure. The page knows its
 * personal sections from the published design, so the server builds ONE widget list from the zone
 * and hands the same list to every island: one batched request per page view. Plus the swap rules
 * the islands share.
 */

type ZoneSection = {
    type: string;
    settings: Record<string, unknown>;
    hidden?: { mobile?: boolean; desktop?: boolean };
};

const shown = (section: ZoneSection) => !(section.hidden?.mobile && section.hidden?.desktop);

/** How many items the home's "Related to items you viewed" rail shows by default. */
export const FOR_YOU_DEFAULT = 12;

/** How many complements the order confirmation asks for ("For your next order", W13); its fallback shows the same. */
export const NEXT_ORDER_COUNT = 8;

/**
 * Whether a deals band or the offer cards render as a personal island (D9): the section's `personalize`
 * switch is on AND the shop's personal recommendations are live (`recs_active`: the owner's switch × the
 * platform rollout). Otherwise the plain public section renders, with no reserved line and no request.
 */
export function personalIsland(settings: Readonly<Record<string, unknown>>, recsActive: boolean | undefined): boolean {
    return settings.personalize !== false && recsActive === true;
}

/** The `for_you_rail` source → the personal widget it asks for (W9; Phase 2: W10, W11). */
export function forYouWidget(source: unknown): "related_viewed" | "popular_in_categories" | "picked_for_you" {
    if (source === "trending_categories") return "popular_in_categories";
    if (source === "picked") return "picked_for_you";
    return "related_viewed";
}

/**
 * The page's personal widgets, in the zone's order: the deals band and the offer cards in personal
 * mode, and "Related to items you viewed". The counts are each section's public fallback size (the
 * deals band's `count`, the offer cards' `max_grids`, the rail's `count`).
 */
export function pageRecsWidgets(zone: readonly ZoneSection[]): RecsWidgetRequest[] {
    const widgets: RecsWidgetRequest[] = [];
    for (const section of zone) {
        if (!shown(section)) continue;
        const { settings } = section;
        if (section.type === "bazaar.deals_rail" && settings.personalize !== false) {
            widgets.push({ key: "deals_for_you", count: settingCount(settings.count, 16, 4, 16) });
        } else if (section.type === "bazaar.offer_grids" && settings.personalize !== false) {
            const widget: RecsWidgetRequest = { key: "offer_cards", count: settingCount(settings.max_grids, 4, 1, 4) };
            if (settings.keep_shopping === false) widget.keep_shopping = false;
            if (settings.deals_card === false) widget.deals_card = false;
            if (settings.price_band === false) widget.price_band = false;
            widgets.push(widget);
        } else if (section.type === "bazaar.for_you_rail") {
            const key = forYouWidget(settings.source);
            widgets.push({ key, count: settingCount(settings.count, FOR_YOU_DEFAULT, key === "picked_for_you" ? 8 : 6, 24) });
        }
        if (widgets.some((widget, index) => widgets.findIndex((other) => other.key === widget.key) !== index)) widgets.pop();
    }
    return widgets;
}

/** The answer's widget of `key`, when it may replace its fallback: live shop, treatment arm, personal. */
export function liveWidget(data: PersonalRecs | null, key: RecsWidgetRequest["key"]) {
    if (!data?.active || data.variant !== "treatment") return null;
    const widget = data.widgets.find((entry) => entry.key === key);
    return widget?.personal ? widget : null;
}

/** One 2×2 offer card as every card renderer draws it (shell fallback and personal alike). */
export interface OfferCardTile {
    href: string;
    image: string | null;
    alt: string;
    /** A whole-percent discount pill, or `null`. */
    percent: number | null;
    /** A sub-category tile's name under its photo. */
    label?: string;
    /** The product behind a recommended product tile (click measurement, "not interested"). */
    recId?: number;
}

export interface OfferCardData {
    /** Stable key (category id, or the deals card). */
    key: string;
    /** The category the card is about (personal cards never repeat a fallback card's category). */
    categoryId: number | null;
    title: string;
    /** The personal cards' subtitle ("Based on your views"); empty for today's cards. */
    subtitle?: string;
    href: string;
    tiles: OfferCardTile[];
    /** What the card is, for measurement: a shop card, or a personal widget. */
    widget?: "keep_shopping" | "category_picks" | "deals_card" | "price_band";
}

/** The copy and links a personal card needs (translated and built on the server). */
export interface PersonalCardCopy {
    /** "Keep shopping for {category}" (`{category}` is replaced). */
    keepShopping: string;
    /** "{category} picks for you". */
    picks: string;
    subtitle: string;
    deals: string;
    dealsHref: string;
    /** "{category} under {price}" (W7; both are replaced, the price formatted by the shop's currency). */
    priceBand: string;
}

/**
 * The cards the island shows (D13): the personal cards first, then today's cards for the categories
 * the personal ones did not take, as many as the fallback shows, so the section keeps its size.
 * `null` (keep the fallback) when there is no personal card or the result would not fill the slots.
 */
export function mergeOfferCards(personal: readonly OfferCardData[], fallback: readonly OfferCardData[]): OfferCardData[] | null {
    if (personal.length === 0 || fallback.length === 0) return null;
    const used = new Set(personal.map((card) => card.categoryId).filter((id) => id !== null));
    const rest = fallback.filter((card) => card.categoryId === null || !used.has(card.categoryId));
    const merged = [...personal, ...rest].slice(0, fallback.length);
    return merged.length >= fallback.length ? merged : null;
}

/** A card's category link from the API's slug (or id). */
export type CategoryHref = (category: { id: number; slug: string | null }) => string;
/** A product card's link. */
export type ProductHref = (product: PersonalCard["items"][number]["product"]) => string;

/**
 * A personal card's title: the merchant's headline for a picks card when the shop set one (the
 * subtitle still names the source), else the default «ادامهٔ خرید در …» / «منتخب … برای شما».
 */
function cardTitle(card: PersonalCard, name: string, copy: PersonalCardCopy): string {
    const headline = card.headline?.trim();
    if (card.kind === "picks" && headline) return headline;
    return (card.kind === "keep_shopping" ? copy.keepShopping : copy.picks).replace("{category}", name);
}

/** The API's personal cards as drawable cards (cards without 4 tiles are dropped). */
export function personalOfferCards(
    cards: readonly PersonalCard[],
    copy: PersonalCardCopy,
    links: {
        category: CategoryHref;
        product: ProductHref;
        image: (product: PersonalCard["items"][number]["product"]) => string | null;
        percent: (product: PersonalCard["items"][number]["product"]) => number | null;
        /** A price-band card's link: the category's listing capped at the threshold (minor units). */
        priceBand?: (category: { id: number; slug: string | null }, priceMax: number) => string;
        /** A threshold as the shopper reads it (the shop's currency). */
        price?: (minor: number) => string;
    },
): OfferCardData[] {
    const out: OfferCardData[] = [];
    for (const card of cards) {
        const name = card.category?.name ?? "";
        const tiles: OfferCardTile[] =
            card.categories.length > 0
                ? card.categories.map((tile) => ({
                      href: links.category(tile.category),
                      image: links.image(tile.product),
                      alt: tile.category.name,
                      percent: null,
                      label: tile.category.name,
                  }))
                : card.items.map((item) => ({
                      href: links.product(item.product),
                      image: links.image(item.product),
                      alt: item.product.name ?? "",
                      percent: links.percent(item.product),
                      recId: item.product.id,
                  }));
        if (tiles.length < 4) continue;
        if (card.kind === "deals") {
            out.push({
                key: "deals",
                categoryId: null,
                title: copy.deals,
                subtitle: copy.subtitle,
                href: copy.dealsHref,
                tiles: tiles.slice(0, 4),
                widget: "deals_card",
            });
            continue;
        }
        if (!card.category) continue;
        if (card.kind === "price_band") {
            if (!card.price_max || !links.priceBand || !links.price) continue;
            out.push({
                key: `price_band-${card.category.id}`,
                categoryId: card.category.id,
                title: copy.priceBand.replace("{category}", name).replace("{price}", links.price(card.price_max)),
                subtitle: copy.subtitle,
                href: links.priceBand(card.category, card.price_max),
                tiles: tiles.slice(0, 4),
                widget: "price_band",
            });
            continue;
        }
        out.push({
            key: `${card.kind}-${card.category.id}`,
            categoryId: card.category.id,
            title: cardTitle(card, name, copy),
            subtitle: copy.subtitle,
            href: links.category(card.category),
            tiles: tiles.slice(0, 4),
            widget: card.kind === "keep_shopping" ? "keep_shopping" : "category_picks",
        });
    }
    return out;
}
