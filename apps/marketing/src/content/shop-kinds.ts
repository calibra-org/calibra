import { toPersianDigits } from "@raayti/shared/digits";

import { formatToman } from "#/lib/format";
import { SHOP_KINDS, type ShopKind } from "#/lib/signup/flow";

import banners from "./shop-banners.json";
import packs from "./shop-kinds.json";

/** A sample product as the sign-up preview draws it: its photo's address and its price, already formatted. */
export interface PreviewProduct {
    name: string;
    photo: string;
    price: string;
    /** The regular price and the discount, when the pack puts the product on sale. */
    was?: string;
    off?: string;
}

/** A banner of the new shop's home, with the words the storefront draws over it. */
export interface PreviewBanner {
    slot: "hero" | "pair" | "tile";
    title: string;
    subtitle?: string;
    art: string;
}

/** One kind of shop: its tile's label, and what a new shop of that kind starts with. */
export interface PreviewKind {
    key: ShopKind;
    label: string;
    categories: string[];
    products: PreviewProduct[];
    banners: PreviewBanner[];
}

/** The photos' folder in `public/` (`apps/api/scripts/build-sample-packs.mjs` writes them, 320px). */
const PHOTOS = "/art/samples";

/** The banners' folder (`apps/api/scripts/build-sample-banners.mjs`), numbered like their list. */
const BANNERS = "/art/banners";

/** A pack's toman price as the storefront prints the number (the unit is drawn apart, smaller). */
const price = (toman: number) => formatToman(toman * 10, { withSymbol: false });

/**
 * The eight kinds in tile order, from the same packs the API seeds a new shop with, so the preview
 * shows the products and the banners the shop really gets. Read on the server and handed to the island as data:
 * the JSON and the formatters never ship.
 */
export function previewKinds(): PreviewKind[] {
    return SHOP_KINDS.map((key) => {
        const pack = packs.find((entry) => entry.key === key);
        if (!pack) throw new Error(`shop-kinds.json has no "${key}" pack`);
        return {
            key,
            label: pack.label,
            categories: pack.categories,
            banners: (banners as Record<ShopKind, Omit<PreviewBanner, "art">[]>)[key].map((banner, index) => ({
                ...banner,
                art: `${BANNERS}/${key}/${index + 1}.webp`,
            })),
            products: pack.products.map((product) => {
                const sale = "sale_price_toman" in product ? product.sale_price_toman : undefined;
                const base = { name: product.name, photo: `${PHOTOS}/${product.photo}.webp` };
                if (!sale) return { ...base, price: price(product.price_toman) };
                return {
                    ...base,
                    price: price(sale),
                    was: price(product.price_toman),
                    off: `٪${toPersianDigits(Math.round((1 - sale / product.price_toman) * 100))}`,
                };
            }),
        };
    });
}
