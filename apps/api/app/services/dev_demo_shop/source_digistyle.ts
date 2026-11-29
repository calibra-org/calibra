import { join } from "node:path";

import { productImageUrl } from "#services/dev_demo_catalog/digikala";
import type { CrawlFetcher } from "#services/dev_demo_catalog/fetcher";
import {
    htmlToPlain,
    isOkEnvelope,
    parseBrand,
    parseDimensionsMm,
    parseFacets,
    parseReviews,
    parseSpecs,
    parseVariant,
    parseWeightGrams,
} from "#services/dev_demo_shop/source_digikala";
import type {
    ListingItem,
    ListingPage,
    ShopProduct,
    SourceBrand,
    SourceQuestion,
    SourceReview,
} from "#services/dev_demo_shop/types";

/**
 * LOCAL-DEV ONLY. Read-only reader for digistyle.com (the Digikala group's fashion site), observed
 * 2026-11-29 as an anonymous guest in headless Playwright. It has its own API host but shares
 * Digikala's product ids, image CDN and review shapes:
 *
 *   GET api.digistyle.com/discovery/api/digistyle/v1/categories/<code>/products?page=N&sort=7&has_selling_stock=1
 *   GET api.digistyle.com/v1/products/<id>/                       product (colour galleries, size + colour variants, specs, fit)
 *   GET api.digistyle.com/v1/products/<id>/rate-reviews/?page=N   reviews (+ true-to-size votes)
 *   GET api.digistyle.com/v3/products/<id>/recommendations/       "similar products" (open to guests, unlike Digikala's)
 *
 * There is no public brand or Q&A endpoint; the brand comes from the product payload. The size
 * guide (`has_size_guide`) is not exposed to guests either — recorded as a flag, listed as a gap.
 * Raw bodies are archived under `digistyle/api/…` in the cache.
 */

export const DIGISTYLE_API_BASE = "https://api.digistyle.com";

export function digistyleListingUrl(code: string, page: number): string {
    return `${DIGISTYLE_API_BASE}/discovery/api/digistyle/v1/categories/${encodeURIComponent(code)}/products?page=${page}&sort=7&has_selling_stock=1`;
}

export function digistyleProductUrl(id: number): string {
    return `${DIGISTYLE_API_BASE}/v1/products/${id}/`;
}

export function digistyleReviewsUrl(id: number, page: number): string {
    return `${DIGISTYLE_API_BASE}/v1/products/${id}/rate-reviews/?page=${page}`;
}

export function digistyleRecommendationsUrl(id: number): string {
    return `${DIGISTYLE_API_BASE}/v3/products/${id}/recommendations/`;
}

function rec(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function arr(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

function str(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function num(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** An image object whose `url` is a string (digistyle) or an array (digikala). */
function imageOf(image: unknown): string | null {
    const url = rec(image)?.url ?? rec(image)?.image_url;
    return productImageUrl(Array.isArray(url) ? url[0] : url);
}

export function parseDigistyleListing(json: unknown): ListingPage | null {
    const data = rec(rec(json)?.data);
    if (!data || !Array.isArray(data.products)) return null;
    const items: ListingItem[] = arr(data.products).flatMap((product) => {
        const p = rec(product);
        const id = num(p?.id);
        const titleFa = str(p?.title_fa);
        if (!p || id === null || !titleFa) return [];
        const variant = rec(p.default_variant);
        return [
            {
                id,
                titleFa,
                status: str(variant?.status) ?? str(p.status) ?? "unknown",
                ratingCount: num(rec(p.rating)?.count) ?? 0,
                ratingRate: num(rec(p.rating)?.rate) ?? 0,
                sellingPrice: num(rec(variant?.price)?.selling_price),
            },
        ];
    });
    const pager = rec(data.pager);
    return {
        items,
        totalPages: num(pager?.total_pages) ?? 1,
        totalItems: num(pager?.total_items) ?? items.length,
        titleFa: str(rec(data.category)?.title_fa),
        facets: parseFacets(data.filters),
    };
}

export function parseDigistyleProduct(json: unknown, relatedIds: number[] = []): ShopProduct | null {
    const p = rec(rec(rec(json)?.data)?.product);
    const id = num(p?.id);
    const titleFa = str(p?.title_fa);
    if (!p || id === null || !titleFa) return null;

    const images: string[] = [];
    const push = (url: string | null) => {
        if (url !== null && !images.includes(url)) images.push(url);
    };
    push(imageOf(rec(p.images)?.main));
    for (const entry of arr(rec(p.images)?.list)) push(imageOf(entry));
    /** Per-colour galleries: every angle of every colour (the first one doubles as the swatch photo). */
    const colorImages = new Map<string, string>();
    for (const color of arr(p.colors)) {
        const c = rec(color);
        const title = str(c?.title);
        const shots = arr(c?.images)
            .map((image) => imageOf(image))
            .filter((url): url is string => url !== null);
        if (title && shots[0]) colorImages.set(title, shots[0]);
        for (const shot of shots) push(shot);
    }

    const specs = parseSpecs(p.specifications);
    const keyFeatures = arr(rec(p.review)?.attributes).flatMap((row) => {
        const r = rec(row);
        const label = str(r?.title);
        const values = arr(r?.values)
            .map((v) => htmlToPlain(v))
            .filter(Boolean);
        return label && values.length > 0 ? [`${label}: ${values.join("، ")}`] : [];
    });
    const variants = arr(p.variants).flatMap((v) => {
        const parsed = parseVariant(v, colorImages);
        return parsed ? [parsed] : [];
    });
    const breadcrumb = arr(p.breadcrumb).flatMap((crumb) => {
        const c = rec(crumb);
        const code = str(rec(rec(c?.url)?.params)?.category_code);
        const title = str(c?.title);
        return code && title ? [{ code, titleFa: title }] : [];
    });
    const rating = rec(p.rating);
    const defaultVariant = variants.find((v) => v.id === num(p.default_variant_id)) ?? variants[0];
    const findSpec = (title: string) => specs.flatMap((g) => g.rows).find((row) => row.title === title)?.values;

    return {
        source: "digistyle",
        id,
        titleFa,
        titleEn: str(p.title_en),
        status: str(p.status) ?? "unknown",
        brand: parseBrand(p.brand),
        breadcrumb,
        images,
        videos: arr(p.videos).flatMap((video) => {
            const v = rec(video);
            const url = str(v?.url);
            return url ? [{ url, cover: str(v?.cover), title: str(v?.title) }] : [];
        }),
        description: htmlToPlain(rec(p.review)?.description) || null,
        expertSections: [],
        keyFeatures,
        specs,
        warranty: defaultVariant?.warranty ?? null,
        tags: [],
        rating: rating ? { rate: num(rating.rate) ?? 0, count: num(rating.count) ?? 0, distribution: {} } : null,
        seo: { title: titleFa, description: null },
        variants,
        badges: arr(p.photo_tag).flatMap((tag) => {
            const text = str(rec(tag)?.title) ?? str(tag);
            return text ? [text] : [];
        }),
        commentsCount: num(rec(p.comments)?.count) ?? 0,
        questionsCount: 0,
        minPriceLastMonth: num(rec(p.properties)?.min_price_in_last_month),
        weightGrams: parseWeightGrams(findSpec("وزن")),
        dimensionsMm: parseDimensionsMm(findSpec("ابعاد")),
        relatedIds,
        hasSizeGuide: p.has_size_guide === true,
    };
}

export function parseRecommendations(json: unknown): number[] {
    return arr(rec(rec(json)?.data)?.products)
        .map((product) => num(rec(product)?.id))
        .filter((id): id is number => id !== null);
}

export class DigistyleShopSource {
    readonly name = "digistyle" as const;

    constructor(private readonly fetcher: CrawlFetcher) {}

    async listing(code: string, page: number): Promise<ListingPage | null> {
        const json = await this.fetcher.json(
            digistyleListingUrl(code, page),
            join("digistyle", "api", "category", code, `best-selling-in-stock-page-${page}.json`),
            isOkEnvelope,
        );
        return json === null ? null : parseDigistyleListing(json);
    }

    async product(id: number): Promise<ShopProduct | null> {
        const [json, recommendations] = await Promise.all([
            this.fetcher.json(digistyleProductUrl(id), join("digistyle", "api", "product", `${id}.json`), isOkEnvelope),
            this.fetcher.json(
                digistyleRecommendationsUrl(id),
                join("digistyle", "api", "recommendations", `${id}.json`),
                isOkEnvelope,
            ),
        ]);
        return json === null
            ? null
            : parseDigistyleProduct(json, recommendations === null ? [] : parseRecommendations(recommendations));
    }

    async reviews(id: number, page: number): Promise<SourceReview[] | null> {
        const json = await this.fetcher.json(
            digistyleReviewsUrl(id, page),
            join("digistyle", "api", "comments", String(id), `page-${page}.json`),
            isOkEnvelope,
        );
        return json === null ? null : (parseReviews(json)?.reviews ?? null);
    }

    /** Digistyle exposes no Q&A to guests. */
    async questions(): Promise<SourceQuestion[]> {
        return [];
    }

    /** No public brand endpoint — the product payload's brand block is used as is. */
    async brand(): Promise<SourceBrand | null> {
        return null;
    }
}
