import { join } from "node:path";

import { DIGIKALA_API_BASE, productImageUrl, productUrl } from "#services/dev_demo_catalog/digikala";
import type { CrawlFetcher } from "#services/dev_demo_catalog/fetcher";
import { decodeHtmlEntities } from "#services/dev_demo_shop/importer_helpers";
import { asciiDigits, parseJalaliDate } from "#services/dev_demo_shop/jalali";
import type {
    ExpertSection,
    ListingItem,
    ListingPage,
    ShopProduct,
    SourceBrand,
    SourceFacet,
    SourceQuestion,
    SourceReview,
    SourceVariant,
    SpecGroup,
    VariantTheme,
} from "#services/dev_demo_shop/types";

/**
 * LOCAL-DEV ONLY. Read-only reader for the public JSON endpoints digikala.com's own web app calls
 * as an anonymous guest (observed 2026-11-29 in headless Playwright, see `apps/api/AGENTS.md` → "Dev
 * demo shops"):
 *
 *   GET discovery/api/v1/category-container/<department>?columns_per_page=3&page=1   department landing (child categories)
 *   GET discovery/api/v2/categories/<code>/products?page=N&sort=7&has_selling_stock=1  listing (26/page, facets, pager)
 *   GET product/v1/products/<id>/                                                     product (variants, specs, expert review, …)
 *   GET v1/rate-review/products/<id>/?page=N&sort=newest                              reviews (20/page; larger page sizes are ignored)
 *   GET v1/product/<id>/questions/?page=N                                             questions + answers (20/page)
 *   GET v1/brands/<code>/                                                             brand (logo, description)
 *
 * Every body is archived in the cache verbatim (`api/<kind>/…`), parsed here into the
 * source-agnostic shapes of `./types`. All prices are Rial.
 */

export const LISTING_SORT_BEST_SELLING = 7;

export function categoryContainerUrl(code: string): string {
    return `${DIGIKALA_API_BASE}/discovery/api/v1/category-container/${encodeURIComponent(code)}?columns_per_page=3&page=1`;
}

export function categoryListingUrl(code: string, page: number): string {
    return `${DIGIKALA_API_BASE}/discovery/api/v2/categories/${encodeURIComponent(code)}/products?page=${page}&sort=${LISTING_SORT_BEST_SELLING}&has_selling_stock=1`;
}

export function reviewsUrl(id: number, page: number): string {
    return `${DIGIKALA_API_BASE}/v1/rate-review/products/${id}/?page=${page}&sort=newest`;
}

export function questionsUrl(id: number, page: number): string {
    return `${DIGIKALA_API_BASE}/v1/product/${id}/questions/?page=${page}`;
}

export function brandUrl(code: string): string {
    return `${DIGIKALA_API_BASE}/v1/brands/${encodeURIComponent(code)}/`;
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

function posInt(value: unknown): number | null {
    const n = num(value);
    return n !== null && n > 0 ? Math.round(n) : null;
}

/** Digikala's envelope: `{ status: 200, data: … }`. */
export function isOkEnvelope(body: unknown): boolean {
    const record = rec(body);
    return record !== null && (record.status === 200 || record.status === undefined) && rec(record.data) !== null;
}

/** First URL of an `{ url: [..] }` image object, normalised. */
function firstImage(image: unknown): string | null {
    return productImageUrl(arr(rec(image)?.url)[0]);
}

/**
 * Digikala's rich text as plain text: markup dropped and every entity decoded exactly once
 * (`&laquo;` → «). The importer HTML-escapes this text again when it builds a description, so an
 * entity left encoded here would be stored double-escaped and shown as a literal `&laquo;`.
 */
export function htmlToPlain(input: unknown): string {
    if (typeof input !== "string") return "";
    const text = input
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|li|h\d)>/gi, "\n")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/gi, " ");
    return decodeHtmlEntities(text)
        .replace(/\r/g, "")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/** The `vertical_product_listing` widget of a v2 category listing. */
function listingWidget(json: unknown): Record<string, unknown> | null {
    for (const widget of arr(rec(rec(json)?.data)?.widgets)) {
        const data = rec(rec(widget)?.data);
        if (data && Array.isArray(data.widgets) && rec(data.pager)) return data;
    }
    return null;
}

export function parseFacets(filters: unknown): SourceFacet[] {
    const out: SourceFacet[] = [];
    for (const [key, raw] of Object.entries(rec(filters) ?? {})) {
        const facet = rec(raw);
        if (!facet) continue;
        const options = [...arr(facet.options), ...arr(facet.top_options)].flatMap((option) => {
            const o = rec(option);
            const id = o?.id;
            const titleFa = str(o?.title_fa) ?? str(o?.title);
            if (!o || (typeof id !== "number" && typeof id !== "string") || !titleFa) return [];
            return [{ id, titleFa, titleEn: str(o.title_en), hex: str(o.hex_code) }];
        });
        const unique = [...new Map(options.map((o) => [String(o.id), o])).values()];
        out.push({ key, title: str(facet.title) ?? key, type: str(facet.type) ?? "checkbox", options: unique });
    }
    return out;
}

export function parseListing(json: unknown): ListingPage | null {
    const data = listingWidget(json);
    if (!data) return null;
    const items: ListingItem[] = [];
    for (const widget of arr(data.widgets)) {
        const w = rec(widget);
        if (w?.type !== "product") continue;
        const p = rec(w.data);
        const id = posInt(p?.id);
        const titleFa = str(p?.title_fa);
        if (!p || id === null || !titleFa) continue;
        const variant = rec(p.default_variant);
        items.push({
            id,
            titleFa,
            status: str(variant?.status) ?? str(p.status) ?? "unknown",
            ratingCount: num(rec(p.rating)?.count) ?? 0,
            ratingRate: num(rec(p.rating)?.rate) ?? 0,
            sellingPrice: posInt(rec(variant?.price)?.selling_price),
        });
    }
    const pager = rec(data.pager);
    const crumbs = arr(data.breadcrumb);
    return {
        items,
        totalPages: posInt(pager?.total_pages) ?? 1,
        totalItems: posInt(pager?.total_items) ?? items.length,
        titleFa: str(rec(crumbs[crumbs.length - 1])?.title) ?? str(rec(data.category)?.title_fa),
        facets: parseFacets(data.filters),
    };
}

/** Child categories of a department landing (`category-container`). */
export function parseCategoryContainer(json: unknown): Array<{ code: string; titleFa: string }> {
    const out: Array<{ code: string; titleFa: string }> = [];
    for (const widget of arr(rec(rec(json)?.data)?.widgets)) {
        const w = rec(widget);
        if (w?.type !== "child_categories") continue;
        for (const category of arr(rec(w.data)?.categories)) {
            const c = rec(category);
            const url = str(rec(c?.url)?.url) ?? "";
            const code = /category-([a-z0-9-]+)/.exec(url)?.[1];
            const titleFa = str(c?.name);
            if (code && titleFa) out.push({ code, titleFa });
        }
    }
    return out;
}

export function parseBrand(raw: unknown): SourceBrand | null {
    const brand = rec(raw);
    const code = str(brand?.code);
    if (!brand || !code) return null;
    return {
        code,
        titleFa: str(brand.title_fa),
        titleEn: str(brand.title_en),
        logoUrl: brandLogoUrl(arr(rec(brand.logo)?.url)[0] ?? rec(brand.logo)?.url),
        descriptionHtml: str(brand.description),
        miscellaneous: code === "miscellaneous" || str(brand.title_fa) === "متفرقه",
    };
}

/** A brand logo on the static CDN (`digikala-brands/…`), resized to 300px; anything else → `null`. */
export function brandLogoUrl(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    try {
        const url = new URL(raw);
        if (url.hostname !== "dkstatics-public.digikala.com" || !url.pathname.startsWith("/digikala-brands/")) return null;
        return `https://${url.hostname}${url.pathname}?x-oss-process=image/resize,m_lfit,h_300,w_300/quality,q_90`;
    } catch {
        return null;
    }
}

/** An expert-review image (`digikala-reviews/…`) on the static CDN, at most 1200px. */
export function reviewImageUrl(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    try {
        const url = new URL(raw);
        if (url.hostname !== "dkstatics-public.digikala.com") return null;
        if (!/^\/digikala-(reviews|comment-files|products)\//.test(url.pathname)) return null;
        if (!/\.(jpe?g|png|webp)$/i.test(url.pathname)) return null;
        return `https://${url.hostname}${url.pathname}?x-oss-process=image/resize,m_lfit,h_1200,w_1200/quality,q_85`;
    } catch {
        return null;
    }
}

export function parseBrandResponse(json: unknown): SourceBrand | null {
    return parseBrand(rec(rec(json)?.data)?.brand);
}

export function parseThemes(raw: unknown): VariantTheme[] {
    return arr(raw).flatMap((theme) => {
        const t = rec(theme);
        const value = rec(t?.value);
        const title = str(value?.title);
        if (!t || !value || !title) return [];
        const nature = str(value.nature) ?? (t.type === "colored" ? "color" : "text");
        return [{ axis: str(t.label) ?? nature, nature, value: title, hex: str(value.hex_code) ?? str(value.code) }];
    });
}

export function parseVariant(raw: unknown, colorImages: Map<string, string>): SourceVariant | null {
    const v = rec(raw);
    const id = posInt(v?.id);
    if (!v || id === null) return null;
    const price = rec(v.price);
    const themes = parseThemes(v.themes);
    const color = themes.find((t) => t.nature === "color");
    const timer = num(price?.timer);
    return {
        id,
        status: str(v.status) ?? "unknown",
        themes,
        sellingPrice: posInt(price?.selling_price),
        rrpPrice: posInt(price?.rrp_price),
        discountPercent: num(price?.discount_percent) ?? 0,
        marketableStock: num(price?.marketable_stock) ?? 0,
        isIncredible: price?.is_incredible === true,
        isPromotion: price?.is_promotion === true,
        offerEndsAt: timer !== null && timer > 0 ? new Date(Date.now() + timer * 1000).toISOString() : null,
        warranty: str(rec(v.warranty)?.title_fa),
        imageUrl: color ? (colorImages.get(color.value) ?? null) : null,
    };
}

export function parseSpecs(raw: unknown): SpecGroup[] {
    return arr(raw).flatMap((group) => {
        const g = rec(group);
        const title = str(g?.title);
        if (!g || !title) return [];
        const rows = arr(g.attributes).flatMap((row) => {
            const r = rec(row);
            const rowTitle = str(r?.title);
            const values = arr(r?.values)
                .map((value) => htmlToPlain(value))
                .filter((value) => value.length > 0);
            return rowTitle && values.length > 0 ? [{ title: rowTitle, values }] : [];
        });
        return rows.length > 0 ? [{ title, rows }] : [];
    });
}

function parseExpertSections(raw: unknown): ExpertSection[] {
    return arr(rec(raw)?.review_sections).flatMap((section) => {
        const s = rec(section);
        if (!s) return [];
        const blocks: ExpertSection["blocks"] = [];
        for (const block of arr(s.sections)) {
            const b = rec(block);
            const text = htmlToPlain(b?.text);
            if (text) blocks.push({ kind: "text", text });
            const image = reviewImageUrl(b?.image);
            if (image) blocks.push({ kind: "image", url: image });
        }
        return blocks.length > 0 ? [{ title: htmlToPlain(s.title), blocks }] : [];
    });
}

/** `"170 گرم"` / `"1.2 کیلوگرم"` → grams. */
export function parseWeightGrams(values: string[] | undefined): number | null {
    const text = asciiDigits(values?.[0] ?? "");
    const match = /(\d+(?:[.,]\d+)?)\s*(کیلوگرم|kg|گرم|g)/i.exec(text);
    if (!match) return null;
    const value = Number(match[1]!.replace(",", "."));
    const grams = /کیلو|kg/i.test(match[2]!) ? value * 1000 : value;
    return grams > 0 && grams < 1_000_000 ? Math.round(grams) : null;
}

/** `"147.6x71.6x7.8 میلی‌متر"` / `"14.7 × 7.1 × 0.8 سانتی‌متر"` → millimetres. */
export function parseDimensionsMm(values: string[] | undefined): { length: number; width: number; height: number } | null {
    const text = asciiDigits(values?.[0] ?? "");
    const parts = text.match(/\d+(?:\.\d+)?/g);
    if (!parts || parts.length < 3) return null;
    const factor = /سانتی|cm/i.test(text) ? 10 : /متر/.test(text) && !/میلی/.test(text) ? 1000 : 1;
    const [length, width, height] = parts.slice(0, 3).map((part) => Math.round(Number(part) * factor));
    if (!length || !width || !height || length > 100_000 || width > 100_000 || height > 100_000) return null;
    return { length, width, height };
}

function specValue(specs: SpecGroup[], title: string): string[] | undefined {
    for (const group of specs) {
        const row = group.rows.find((r) => r.title.replace(/\s+/g, "") === title.replace(/\s+/g, ""));
        if (row) return row.values;
    }
    return undefined;
}

export function parseShopProduct(json: unknown): ShopProduct | null {
    const data = rec(rec(json)?.data);
    const p = rec(data?.product);
    const id = posInt(p?.id);
    const titleFa = str(p?.title_fa);
    if (!data || !p || id === null || !titleFa) return null;

    const images: string[] = [];
    const push = (url: string | null) => {
        if (url !== null && !images.includes(url)) images.push(url);
    };
    push(firstImage(rec(p.images)?.main));
    for (const entry of arr(rec(p.images)?.list)) push(firstImage(entry));

    const colorImages = new Map<string, string>();
    for (const color of arr(p.colors)) {
        const c = rec(color);
        const title = str(c?.title);
        const image = arr(c?.images)
            .map((i) => firstImage(i) ?? productImageUrl(i))
            .find(Boolean);
        if (title && image) colorImages.set(title, image);
    }

    const specs = parseSpecs(p.specifications);
    const expert = rec(p.expert_reviews);
    const review = rec(p.review);
    const description = htmlToPlain(str(expert?.description) ?? str(review?.description) ?? "") || null;
    const keyFeatures = arr(review?.attributes).flatMap((row) => {
        const r = rec(row);
        const label = str(r?.title);
        const values = arr(r?.values)
            .map((v) => htmlToPlain(v))
            .filter(Boolean);
        return label && values.length > 0 ? [`${label}: ${values.join("، ")}`] : [];
    });

    const rating = rec(p.rating);
    const distribution: Record<string, number> = {};
    for (const [key, value] of Object.entries(rec(rating?.percentages) ?? {})) {
        const n = num(value);
        if (n !== null) distribution[String(Math.round(Number(key) / 20))] = n;
    }
    const breadcrumb = arr(p.breadcrumb).flatMap((crumb) => {
        const c = rec(crumb);
        const code = str(c?.code);
        const title = str(c?.title);
        return code && title ? [{ code, titleFa: title }] : [];
    });
    const variants = arr(p.variants).flatMap((v) => {
        const parsed = parseVariant(v, colorImages);
        return parsed ? [parsed] : [];
    });
    const defaultVariant = rec(p.default_variant);
    const seo = rec(data.seo);
    const badges = [
        ...arr(defaultVariant?.variant_badges).map((b) => str(rec(rec(b)?.payload)?.text)),
        ...arr(p.badges).map((b) => str(rec(b)?.title) ?? str(rec(rec(b)?.payload)?.text)),
    ].filter((b): b is string => b !== null);

    return {
        source: "digikala",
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
        description,
        expertSections: parseExpertSections(expert),
        keyFeatures,
        specs,
        warranty: str(rec(defaultVariant?.warranty)?.title_fa),
        tags: arr(p.tags).flatMap((tag) => {
            const name = str(rec(tag)?.name);
            return name ? [name] : [];
        }),
        rating: rating ? { rate: num(rating.rate) ?? 0, count: num(rating.count) ?? 0, distribution } : null,
        seo: { title: str(seo?.title), description: str(seo?.description) },
        variants,
        badges: [...new Set(badges)],
        commentsCount: num(p.comments_count) ?? 0,
        questionsCount: num(p.questions_count) ?? 0,
        minPriceLastMonth: posInt(rec(p.properties)?.min_price_in_last_month),
        weightGrams: parseWeightGrams(specValue(specs, "وزن")),
        dimensionsMm: parseDimensionsMm(specValue(specs, "ابعاد")),
        relatedIds: [],
        hasSizeGuide: p.has_size_guide === true,
    };
}

/**
 * Reviews of a `rate-review` page. The plain `comments` list arrives with its pros/cons stripped;
 * the `media_comments` block (reviews with photos, across all pages) carries title, pros and cons —
 * both are read, de-duplicated by id. `recommendation_status` / `recommend` map to the "I recommend
 * it" flag when present (`null` otherwise).
 */
export function parseReviews(json: unknown): { reviews: SourceReview[]; totalPages: number } | null {
    const data = rec(rec(json)?.data);
    if (!data || !Array.isArray(data.comments)) return null;
    const seen = new Set<number>();
    const reviews = [...arr(data.media_comments), ...arr(data.comments)].flatMap((comment): SourceReview[] => {
        const c = rec(comment);
        const id = posInt(c?.id);
        const body = htmlToPlain(c?.body);
        if (!c || id === null || !body || seen.has(id) || (c.status !== undefined && c.status !== "approved")) return [];
        seen.add(id);
        const rate = num(c.rate);
        const strings = (value: unknown) =>
            arr(value)
                .map((v) => htmlToPlain(v))
                .filter(Boolean);
        const recommendation =
            str(c.recommendation_status) ??
            (c.recommend === true ? "recommended" : c.recommend === false ? "not_recommended" : null);
        return [
            {
                id,
                rating: rate !== null && rate >= 1 ? Math.min(5, Math.round(rate)) : 5,
                title: htmlToPlain(c.title) || null,
                body,
                pros: strings(c.advantages),
                cons: strings(c.disadvantages),
                likes: num(rec(c.reactions)?.likes) ?? 0,
                dislikes: num(rec(c.reactions)?.dislikes) ?? 0,
                isBuyer: c.is_buyer === true || c.is_buyer === 1,
                recommended: recommendation === "recommended" ? true : recommendation === "not_recommended" ? false : null,
                createdAt: parseJalaliDate(c.created_at),
                purchasedVariant: str(rec(rec(c.purchased_item)?.color)?.title) ?? str(rec(rec(c.purchased_item)?.size)?.title),
                imageUrls: arr(c.files).flatMap((file) => {
                    const url = reviewImageUrl(arr(rec(file)?.url)[0]);
                    return url ? [url] : [];
                }),
            },
        ];
    });
    return { reviews, totalPages: posInt(rec(data.pager)?.total_pages) ?? 1 };
}

export function parseQuestions(json: unknown): { questions: SourceQuestion[]; totalPages: number } | null {
    const data = rec(rec(json)?.data);
    if (!data || !Array.isArray(data.questions)) return null;
    const questions = arr(data.questions).flatMap((question): SourceQuestion[] => {
        const q = rec(question);
        const id = posInt(q?.id);
        const text = htmlToPlain(q?.text);
        if (!q || id === null || !text) return [];
        return [
            {
                id,
                text,
                createdAt: parseJalaliDate(q.created_at),
                answerCount: num(q.answer_count) ?? 0,
                answers: arr(q.answers).flatMap((answer) => {
                    const a = rec(answer);
                    const answerId = posInt(a?.id);
                    const answerText = htmlToPlain(a?.text);
                    if (!a || answerId === null || !answerText) return [];
                    return [
                        {
                            id: answerId,
                            text: answerText,
                            likes: num(rec(a.reactions)?.likes) ?? 0,
                            dislikes: num(rec(a.reactions)?.dislikes) ?? 0,
                            byShop: a.type === "seller",
                            createdAt: parseJalaliDate(a.created_at),
                        },
                    ];
                }),
            },
        ];
    });
    return { questions, totalPages: posInt(rec(data.pager)?.total_pages) ?? 1 };
}

/**
 * The cached, adaptive reader for one Digikala-family API. Every call archives the raw body under
 * `api/…` in the cache and returns the parsed shape, or `null` when the request failed.
 */
export class DigikalaShopSource {
    readonly name = "digikala" as const;

    constructor(private readonly fetcher: CrawlFetcher) {}

    async categoryContainer(code: string): Promise<Array<{ code: string; titleFa: string }> | null> {
        const json = await this.fetcher.json(
            categoryContainerUrl(code),
            join("api", "category-container", `${code}.json`),
            isOkEnvelope,
        );
        return json === null ? null : parseCategoryContainer(json);
    }

    async listing(code: string, page: number): Promise<ListingPage | null> {
        const json = await this.fetcher.json(
            categoryListingUrl(code, page),
            join("api", "category", code, `best-selling-in-stock-page-${page}.json`),
            isOkEnvelope,
        );
        return json === null ? null : parseListing(json);
    }

    async product(id: number): Promise<ShopProduct | null> {
        const json = await this.fetcher.json(productUrl(id), join("api", "product", `${id}.json`), isOkEnvelope);
        return json === null ? null : parseShopProduct(json);
    }

    async reviews(id: number, page: number): Promise<SourceReview[] | null> {
        const json = await this.fetcher.json(
            reviewsUrl(id, page),
            join("api", "comments", String(id), `newest-page-${page}.json`),
            isOkEnvelope,
        );
        return json === null ? null : (parseReviews(json)?.reviews ?? null);
    }

    async questions(id: number, page: number): Promise<SourceQuestion[] | null> {
        const json = await this.fetcher.json(
            questionsUrl(id, page),
            join("api", "questions", String(id), `page-${page}.json`),
            isOkEnvelope,
        );
        return json === null ? null : (parseQuestions(json)?.questions ?? null);
    }

    async brand(code: string): Promise<SourceBrand | null> {
        const json = await this.fetcher.json(brandUrl(code), join("api", "brand", `${code}.json`), isOkEnvelope);
        return json === null ? null : parseBrandResponse(json);
    }
}
