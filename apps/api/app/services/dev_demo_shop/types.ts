/**
 * Source-agnostic shapes the demo-shop crawler produces and the importer consumes. A source
 * (`digikala`, `digistyle`) parses its own JSON into these; nothing downstream reads raw payloads
 * (those stay in the cache archive).
 */

export type SourceName = "digikala" | "digistyle";

export interface ListingItem {
    id: number;
    titleFa: string;
    /** `marketable` / `out_of_stock` / … as the source reports it. */
    status: string;
    ratingCount: number;
    /** 0–100. */
    ratingRate: number;
    sellingPrice: number | null;
}

export interface ListingPage {
    items: ListingItem[];
    totalPages: number;
    totalItems: number;
    /** Root title as the listing breadcrumb names it (fa). */
    titleFa: string | null;
    /** Filter facets exactly as the source exposes them (archived, mapped to shop attributes). */
    facets: SourceFacet[];
}

export interface SourceFacet {
    /** `brands`, `color_palettes`, `attribute_2251`, … */
    key: string;
    title: string;
    type: string;
    options: Array<{ id: string | number; titleFa: string; titleEn: string | null; hex: string | null }>;
}

export interface SourceBrand {
    code: string;
    titleFa: string | null;
    titleEn: string | null;
    logoUrl: string | null;
    descriptionHtml: string | null;
    miscellaneous: boolean;
}

export interface SourceCategoryRef {
    code: string;
    titleFa: string;
}

export interface SpecGroup {
    title: string;
    rows: Array<{ title: string; values: string[] }>;
}

export interface ExpertSection {
    title: string;
    blocks: Array<{ kind: "text"; text: string } | { kind: "image"; url: string }>;
}

/** One variation axis value, e.g. `{ axis: "رنگ", value: "آبی", hex: "#0000FF" }`. */
export interface VariantTheme {
    axis: string;
    /** `color` for swatches, otherwise the source's nature (`size`, `storage`, …) or `text`. */
    nature: string;
    value: string;
    hex: string | null;
}

export interface SourceVariant {
    id: number;
    status: string;
    themes: VariantTheme[];
    sellingPrice: number | null;
    rrpPrice: number | null;
    discountPercent: number;
    /** Stock the source reports as sellable right now (Digikala caps it at small numbers). */
    marketableStock: number;
    isIncredible: boolean;
    isPromotion: boolean;
    /** End of a timed special offer, when the source exposes one. */
    offerEndsAt: string | null;
    warranty: string | null;
    imageUrl: string | null;
}

export interface ShopProduct {
    source: SourceName;
    id: number;
    titleFa: string;
    titleEn: string | null;
    status: string;
    brand: SourceBrand | null;
    /** Category path below the site root, outermost first (the product itself excluded). */
    breadcrumb: SourceCategoryRef[];
    /** Main image first, then the full gallery, normalised, de-duplicated. */
    images: string[];
    videos: Array<{ url: string; cover: string | null; title: string | null }>;
    /** Plain-text intro paragraphs ("معرفی"). */
    description: string | null;
    expertSections: ExpertSection[];
    /** "ویژگی‌های کالا" bullets as `label: value` strings. */
    keyFeatures: string[];
    specs: SpecGroup[];
    warranty: string | null;
    tags: string[];
    rating: { rate: number; count: number; distribution: Record<string, number> } | null;
    seo: { title: string | null; description: string | null };
    variants: SourceVariant[];
    badges: string[];
    commentsCount: number;
    questionsCount: number;
    /** Lowest price in the last month (Rial), when exposed — archived as price-history hint. */
    minPriceLastMonth: number | null;
    /** Weight in grams parsed from the specs, when present. */
    weightGrams: number | null;
    /** Dimensions in millimetres parsed from the specs, when present. */
    dimensionsMm: { length: number; width: number; height: number } | null;
    /** Product ids the source links as related / similar (empty when it exposes none). */
    relatedIds: number[];
    hasSizeGuide: boolean;
}

export interface SourceReview {
    id: number;
    /** 1–5. */
    rating: number;
    title: string | null;
    body: string;
    pros: string[];
    cons: string[];
    likes: number;
    dislikes: number;
    isBuyer: boolean;
    recommended: boolean | null;
    createdAt: Date | null;
    /** Purchased variant label (e.g. the colour), never the seller. */
    purchasedVariant: string | null;
    imageUrls: string[];
}

export interface SourceQuestion {
    id: number;
    text: string;
    createdAt: Date | null;
    answerCount: number;
    answers: Array<{ id: number; text: string; likes: number; dislikes: number; byShop: boolean; createdAt: Date | null }>;
}
