import { SHOP_KINDS, type ShopKind } from "#/lib/signup/flow";

import packs from "./shop-kinds.json";
import shops from "./signup-shops.json";

/** A product on the preview's deals rail, its prices already in Persian digits. */
export interface PreviewDeal {
    name: string;
    price: string;
    was: string;
    off: string;
}

/** One kind of shop: its tile's label, and the sample shop of that kind the preview wears. */
export interface PreviewKind {
    key: ShopKind;
    label: string;
    /** The shop's own palette, as the storefront's theme engine renders it. */
    colors: Record<"accent" | "ink" | "from" | "to" | "soft" | "wash", string>;
    /** «۸ کالا همین حالا با تخفیف». */
    onSale: string;
    categories: string[];
    hero: { title: string; subtitle: string };
    tiles: string[];
    pair: string[];
    deals: PreviewDeal[];
    /** A category's card: its title and the discount on each of its four photos ("" for none). */
    offers: { title: string; off: string[] }[];
}

/**
 * The eight kinds in tile order, each with its sample shop as `apps/api/scripts/build-signup-shops.mjs`
 * read it off the real storefront. Read on the server and handed to the island as data.
 */
export function previewKinds(): PreviewKind[] {
    return SHOP_KINDS.map((key) => {
        const pack = packs.find((entry) => entry.key === key);
        if (!pack) throw new Error(`shop-kinds.json has no "${key}" pack`);
        return { key, label: pack.label, ...shops[key] };
    });
}
