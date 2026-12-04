import { pickCategoryImage } from "#/lib/category-image";
import { type CardProduct, cardRating } from "#/lib/client/card-product";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";

import type { CategoryNode } from "./category-tree";
import { hasLiveDeal, isSoldOut, saleDiscount } from "./product";

/**
 * Pure composition rules for the bazaar home: which products feed the hero, how deals are ordered,
 * how the top categories split into offer grids and rails, and what the generated promo banners
 * say. Everything reads the API's own fields — prices are never computed here, and "on sale" is the
 * API's `on_sale`.
 */

/** A category with the products loaded for it (one `GET /products?category=…` per top category). */
export interface CategoryProducts {
    node: CategoryNode;
    products: CardProduct[];
}

/**
 * Hero slide products: the featured ones first, topped up from `fallback` (newest), de-duplicated,
 * only products with an image and a price, at most `max`.
 */
export function pickHeroProducts<T extends CardProduct>(featured: readonly T[], fallback: readonly T[], max = 4): T[] {
    const seen = new Set<number>();
    const out: T[] = [];
    for (const product of [...featured, ...fallback]) {
        if (out.length >= max) break;
        if (seen.has(product.id) || !productImageSrc(product) || isSoldOut(product)) continue;
        if (product.effective_price === null || product.effective_price === undefined) continue;
        seen.add(product.id);
        out.push(product);
    }
    return out;
}

/**
 * The deals rail order: only products on sale now; live deals with a known end come first, the one
 * ending soonest leading, then open-ended sales in their original order.
 */
export function orderDeals<T extends Pick<CardProduct, "on_sale" | "sale_ends_at">>(products: readonly T[], now: number): T[] {
    const live = products.filter((product) => product.on_sale);
    const timed = live
        .filter((product) => hasLiveDeal(product, now))
        .sort((a, b) => Date.parse(a.sale_ends_at!) - Date.parse(b.sale_ends_at!));
    const open = live.filter((product) => !hasLiveDeal(product, now));
    return [...timed, ...open];
}

/** A stable re-order with on-sale products first (offer grids lead with real offers). */
export function onSaleFirst<T extends Pick<CardProduct, "on_sale">>(products: readonly T[]): T[] {
    return [...products.filter((p) => p.on_sale), ...products.filter((p) => !p.on_sale)];
}

/** The biggest real discount in a list (whole percent), or `null` when nothing is on sale. */
export function bestDiscount(
    products: readonly Pick<CardProduct, "on_sale" | "regular_price" | "effective_price">[],
): number | null {
    let best: number | null = null;
    for (const product of products) {
        const percent = saleDiscount(product);
        if (percent !== null && (best === null || percent > best)) best = percent;
    }
    return best;
}

/** Persian/Arabic letters: text written in the shop's Persian voice. */
const ARABIC_SCRIPT = /[\u0600-\u06FF]/;

/**
 * The hero's headline text: the shop tagline when it reads in the page's language, else `null` (the
 * hero then shows its own localized headline). Taglines have no translations yet, so a Persian
 * tagline never heads the English page above English copy.
 */
export function heroTagline(tagline: string | null | undefined, locale: string): string | null {
    const text = tagline?.trim();
    if (!text) return null;
    if (locale !== "fa" && ARABIC_SCRIPT.test(text)) return null;
    return text;
}

/**
 * The image a category tile shows: the category's own image when the API sends one, else a photo
 * from that category's products (`pickCategoryImage()`: one named like the category first, avoiding
 * photos in `used`), else `null` (an icon tile).
 */
export function categoryTileImage(
    node: Pick<CategoryNode, "image" | "name">,
    products: readonly CardProduct[],
    used?: Set<string>,
): string | null {
    if (node.image) return node.image;
    return pickCategoryImage(node.name, products, used);
}

/**
 * Split the loaded top categories into the home's two category blocks without repeating a
 * product: up to `grids` "top offers in ‹category›" 2×2 grids (categories with at least 4 products,
 * on-sale first), and up to `rails` category rails from the categories not used by a grid (or,
 * when the shop has too few categories, from the grid categories' remaining products). Rails carry
 * at most `railSize` cards: the home is long, and every card is HTML + payload on the first load.
 */
export function planCategorySections(
    lists: readonly CategoryProducts[],
    options: { grids?: number; rails?: number; gridSize?: number; minRail?: number; railSize?: number } = {},
): { grids: CategoryProducts[]; rails: CategoryProducts[] } {
    const { grids: gridCount = 4, rails: railCount = 3, gridSize = 4, minRail = 4, railSize = 8 } = options;
    const grids: CategoryProducts[] = [];
    const used = new Set<number>();
    for (const list of lists) {
        if (grids.length >= gridCount) break;
        if (list.products.length < gridSize) continue;
        grids.push({ node: list.node, products: onSaleFirst(list.products).slice(0, gridSize) });
        used.add(list.node.id);
    }
    const rails: CategoryProducts[] = [];
    for (const list of lists) {
        if (rails.length >= railCount) break;
        if (used.has(list.node.id) || list.products.length < minRail) continue;
        rails.push({ node: list.node, products: list.products.slice(0, railSize) });
    }
    for (const grid of grids) {
        if (rails.length >= railCount) break;
        const shown = new Set(grid.products.map((p) => p.id));
        const source = lists.find((list) => list.node.id === grid.node.id)!;
        const rest = source.products.filter((p) => !shown.has(p.id));
        if (rest.length >= minRail) rails.push({ node: grid.node, products: rest.slice(0, railSize) });
    }
    return { grids, rails };
}

/**
 * Products that have reviews, best rated first (ties: more reviews), or `[]` below `min` rated products.
 * `minRating` (the Composer's "rating floor") keeps only products rated at least that much.
 */
export function topRated<T extends Pick<CardProduct, "rating_average" | "review_count">>(
    products: readonly T[],
    min = 4,
    minRating = 0,
): T[] {
    const rated = products
        .map((product) => ({ product, rating: cardRating(product) }))
        .filter((row): row is { product: T; rating: { average: number; count: number } } => row.rating !== null)
        .filter((row) => row.rating.average >= minRating)
        .sort((a, b) => b.rating.average - a.rating.average || b.rating.count - a.rating.count)
        .map((row) => row.product);
    return rated.length >= min ? rated : [];
}

/** One generated promo banner (the API has no merchandising yet, gap G7). */
export interface PromoBanner {
    /** `discount`: "up to N% off ‹category›"; `explore`: "discover ‹category›". */
    kind: "discount" | "explore";
    category: Pick<CategoryNode, "id" | "name" | "href">;
    /** The biggest live discount in the category (for `discount`). */
    percent: number | null;
    /** Up to two product images to compose on the banner. */
    images: string[];
    /** Where the banner goes: the category's on-sale listing, or the category page. */
    href: string;
}

/**
 * Promo banners from real data: one per category, discount banners (biggest discount first) before
 * explore banners, at most `max`. A category needs at least one product image to get a banner.
 */
export function buildPromoBanners(lists: readonly CategoryProducts[], max = 4): PromoBanner[] {
    const banners: PromoBanner[] = lists
        .map((list): PromoBanner | null => {
            const percent = bestDiscount(list.products);
            const imageSource = percent !== null ? onSaleFirst(list.products) : list.products;
            const images = imageSource
                .map((p) => productImageSrc(p))
                .filter((src): src is string => typeof src === "string" && src !== "")
                .slice(0, 2);
            if (images.length === 0) return null;
            const category = { id: list.node.id, name: list.node.name, href: list.node.href };
            return percent !== null
                ? {
                      kind: "discount",
                      category,
                      percent,
                      images,
                      href: routes.products.generate(undefined, { category: list.node.id, on_sale: "1" }),
                  }
                : { kind: "explore", category, percent: null, images, href: list.node.href };
        })
        .filter((banner): banner is PromoBanner => banner !== null);
    const discount = banners.filter((b) => b.kind === "discount").sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0));
    const explore = banners.filter((b) => b.kind === "explore");
    return [...discount, ...explore].slice(0, max);
}

/**
 * Composer settings → what the home sections render. The package validates and normalizes every
 * stored value; these helpers still read defensively (a value from an older or newer manifest falls
 * back to today's behaviour instead of breaking the page).
 */

/** A localized setting text for `locale` (English falls back to Persian), or `null` when empty. */
export function settingText(value: unknown, locale: string): string | null {
    if (!value || typeof value !== "object") return null;
    const text = value as { fa?: unknown; en?: unknown };
    const pick = (raw: unknown) => (typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null);
    return locale === "en" ? (pick(text.en) ?? pick(text.fa)) : pick(text.fa);
}

/** A whole-number setting clamped to `[min, max]`, else `fallback`. */
export function settingCount(value: unknown, fallback: number, min = 1, max = 100): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** A picked collection / category (`{ id }`), or `null`. */
export function settingRef(value: unknown): number | null {
    const id = (value as { id?: unknown } | null | undefined)?.id;
    return typeof id === "number" && Number.isInteger(id) && id > 0 ? id : null;
}

/** The "rating floor" select (`any` / `4` / `4.5`) as a number (0 = any). */
export function ratingFloor(value: unknown): number {
    const floor = typeof value === "string" ? Number.parseFloat(value) : Number.NaN;
    return Number.isFinite(floor) && floor > 0 && floor <= 5 ? floor : 0;
}

/** A theme tone a section may pick. */
export type SectionTone = "default" | "muted" | "accent_soft" | "accent";

/**
 * Tone → the block's surface. Only theme tokens (the branding engine keeps each AA): `default` is a
 * bordered surface, `muted` the neutral fill, `accent_soft` the brand tint, `accent` the brand fill.
 */
export const TONE_CLASSES: Record<SectionTone, string> = {
    default: "border border-divider bg-surface text-foreground",
    muted: "bg-muted text-foreground",
    accent_soft: "bg-accent-soft text-foreground",
    accent: "bg-accent text-accent-foreground",
};

/** The surface classes of a tone setting, `fallback`'s for anything unknown. */
export function toneClasses(value: unknown, fallback: SectionTone = "muted"): string {
    return typeof value === "string" && Object.hasOwn(TONE_CLASSES, value)
        ? TONE_CLASSES[value as SectionTone]
        : TONE_CLASSES[fallback];
}

/** The promo strip's looks: today's deal gradient, the soft brand tint, or the neutral fill. */
export const STRIP_STYLES = {
    deal: {
        bar: "bg-linear-to-l from-deal to-deal-strong text-deal-foreground rtl:bg-linear-to-r",
        pill: "bg-deal-foreground/15 group-hover:bg-deal-foreground/25",
    },
    accent_soft: { bar: "bg-accent-soft text-accent-ink", pill: "bg-surface group-hover:bg-background" },
    muted: { bar: "bg-muted text-foreground", pill: "bg-surface group-hover:bg-background" },
} as const;

export type StripStyle = (typeof STRIP_STYLES)[keyof typeof STRIP_STYLES];

/** The promo strip look of a `style` setting (today's deal gradient for anything unknown). */
export function stripStyle(value: unknown): StripStyle {
    return typeof value === "string" && Object.hasOwn(STRIP_STYLES, value)
        ? STRIP_STYLES[value as keyof typeof STRIP_STYLES]
        : STRIP_STYLES.deal;
}

/** Shortcut keys that lead into the shopper's account (hidden when the merchant turns them off). */
export const ACCOUNT_SHORTCUTS: readonly string[] = ["orders", "lists"];

/** The shortcuts to show: all of them, or all but the account ones. */
export function visibleShortcuts<T extends { key: string }>(all: readonly T[], accountLinks: boolean): T[] {
    return accountLinks ? [...all] : all.filter((item) => !ACCOUNT_SHORTCUTS.includes(item.key));
}

/** A category anywhere in the menu tree (depth-first), or `null`. */
export function findCategoryNode(tree: readonly CategoryNode[], id: number): CategoryNode | null {
    for (const node of tree) {
        if (node.id === id) return node;
        const found = findCategoryNode(node.children, id);
        if (found) return found;
    }
    return null;
}

/** Brand tiles for the brand row: only those with a logo when `logosOnly`. */
export function brandRow<T extends { image: string | null }>(brands: readonly T[], logosOnly: boolean): T[] {
    return logosOnly ? brands.filter((brand) => brand.image) : [...brands];
}

/** One promise of a service-badges section, resolved for a locale. */
export interface BadgeItem {
    icon: string;
    title: string;
    body: string | null;
}

/**
 * The badges to render: only icons the storefront can draw (`known`), only items with a title in this
 * locale, at most `limit` (four on the home strip).
 */
export function badgeItems(items: unknown, locale: string, known: ReadonlySet<string>, limit = 4): BadgeItem[] {
    if (!Array.isArray(items)) return [];
    const out: BadgeItem[] = [];
    for (const item of items) {
        const icon = (item as { icon?: unknown } | null)?.icon;
        if (typeof icon !== "string" || !known.has(icon)) continue;
        const title = settingText((item as { title?: unknown }).title, locale);
        if (!title) continue;
        out.push({ icon, title, body: settingText((item as { body?: unknown }).body, locale) });
        if (out.length === limit) break;
    }
    return out;
}

/** The category rail sorts a merchant can pick (anything else reads as popularity). */
export const CATEGORY_RAIL_SORTS = ["popularity", "trending", "newest", "discount"] as const;
export type CategoryRailSort = (typeof CATEGORY_RAIL_SORTS)[number];

export function categoryRailSort(value: unknown): CategoryRailSort {
    return (CATEGORY_RAIL_SORTS as readonly unknown[]).includes(value) ? (value as CategoryRailSort) : "popularity";
}

/**
 * How many offer grids the page shows (the offer-grids section's `max_grids`, 0 without one), so the
 * category rails skip exactly the categories the grids took, wherever the two sit on the page.
 */
export function offerGridCount(
    zone: readonly { type: string; settings: Record<string, unknown>; hidden?: { mobile?: boolean; desktop?: boolean } }[],
): number {
    const grids = zone.find((section) => section.type === "bazaar.offer_grids");
    if (!grids || (grids.hidden?.mobile && grids.hidden?.desktop)) return 0;
    return settingCount(grids.settings.max_grids, 4, 1, 4);
}

/**
 * Up to `max` products taken in turns from each list (first of each, then second of each, …),
 * de-duplicated by id. A category spotlight fills its four cards this way from the sub-categories
 * when the category itself links few products directly (the catalog links products to leaves).
 */
export function roundRobin<T extends { id: number }>(lists: readonly (readonly T[])[], max: number): T[] {
    const out: T[] = [];
    const seen = new Set<number>();
    const longest = Math.max(0, ...lists.map((list) => list.length));
    for (let index = 0; index < longest && out.length < max; index += 1) {
        for (const list of lists) {
            const item = list[index];
            if (!item || seen.has(item.id)) continue;
            seen.add(item.id);
            out.push(item);
            if (out.length === max) break;
        }
    }
    return out;
}

/** The listing a category rail's "see all" opens: that category, in the rail's own order. */
export function categoryRailHref(id: number, sort: CategoryRailSort): string {
    /** `trending` is a rails-only order (it never paginates), so "see all" opens the category's best sellers. */
    return routes.products.generate(undefined, { category: id, sort: sort === "trending" ? "popularity" : sort });
}

/** A rail needs this many trending items before it shows "Trending this week"; else best sellers (W16 fallback). */
export const TRENDING_MIN = 4;

/**
 * A trending rail's list (W16): the trending items when there are enough, else the best sellers, and
 * which of the two it is, so the rail titles itself honestly.
 */
export function trendingOrBest<T>(
    trending: readonly T[],
    best: readonly T[],
    min = TRENDING_MIN,
): { products: T[]; trending: boolean } {
    return trending.length >= min ? { products: [...trending], trending: true } : { products: [...best], trending: false };
}

/**
 * The message key of a category's popularity-ranked rail (W15, D11): "best sellers in …" only once the
 * shop's rank rests on sales, else "most viewed in …" (a list ranked by engagement is no best-seller list).
 */
export function bestSellersInKey(rankedBy: "sales" | "engagement" | null | undefined): "bestSellersIn" | "mostViewedIn" {
    return rankedBy === "sales" ? "bestSellersIn" : "mostViewedIn";
}

/** A best-seller section's `rank` setting (`best_selling` default). */
export function rankSetting(value: unknown): "best_selling" | "trending" {
    return value === "trending" ? "trending" : "best_selling";
}
