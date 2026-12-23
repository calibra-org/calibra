import { promises as fs } from "node:fs";
import { join } from "node:path";

import { imageCachePath, isImageBody } from "#services/dev_demo_catalog/digikala";
import { type CrawlFetcher, mapConcurrent, writeFileAtomic } from "#services/dev_demo_catalog/fetcher";
import { firstCleanPhoto, looksLike, photoHash } from "#services/dev_demo_shop/photo_check";
import { type DemoShopPreset, type DemoShopQuality, rootQuotas } from "#services/dev_demo_shop/shops";
import type {
    ListingItem,
    ListingPage,
    ShopProduct,
    SourceBrand,
    SourceFacet,
    SourceQuestion,
    SourceReview,
} from "#services/dev_demo_shop/types";

/**
 * LOCAL-DEV ONLY. Fetch phase of `dev:demo-shop`: pick ~`count` popular in-stock products spread
 * over the preset's root categories and pull everything the source exposes for each — product JSON,
 * the newest review page, the first Q&A page, the brand, and every image the import will use — into
 * the cache. Pipelined: listings are prefetched up front, then several products are in flight at
 * once, each fanning out to its reviews / questions / brand / images in parallel; the fetcher's two
 * pools enforce the real limits. Everything lands in the cache first, so a crash or a WAF halt
 * leaves a resumable state: a re-run replays cached bodies with zero network.
 */

/** The source a crawl reads; `DigikalaShopSource` (and digistyle's reader) implement it. */
export interface ShopSource {
    readonly name: string;
    listing(code: string, page: number): Promise<ListingPage | null>;
    product(id: number): Promise<ShopProduct | null>;
    reviews(id: number, page: number): Promise<SourceReview[] | null>;
    questions(id: number, page: number): Promise<SourceQuestion[] | null>;
    brand(code: string): Promise<SourceBrand | null>;
}

export interface CrawlOptions {
    preset: DemoShopPreset;
    count: number;
    /** Stop after N products (testing / partial runs). */
    limit?: number;
    skipReviews: boolean;
    /** Gallery images downloaded per product (main included). */
    gallery: number;
    /** Expert-review images downloaded per product. */
    expertImages: number;
    /** Products in flight at once. */
    productConcurrency: number;
    onProgress?: (message: string) => void;
}

export interface CrawledProduct {
    root: string;
    product: ShopProduct;
    reviews: SourceReview[];
    questions: SourceQuestion[];
    brand: SourceBrand | null;
    /** Source URL → absolute cached file, for every image that downloaded. */
    files: Map<string, string>;
}

export interface CrawlResult {
    products: CrawledProduct[];
    roots: Array<{ code: string; titleFa: string | null; quota: number; picked: number; totalItems: number }>;
    facets: Map<string, SourceFacet[]>;
    halted: boolean;
    seconds: number;
}

/** Listing pages fetched per root: enough for twice the quota (26 items/page), at most 8. */
export function listingPagesFor(quota: number, perPage = 26): number {
    return Math.max(1, Math.min(8, Math.ceil((quota * 2) / perPage)));
}

/**
 * Order a root's candidates: in-stock first, then by review count (popularity), ids already taken
 * by an earlier root skipped.
 */
export function rankCandidates(items: ListingItem[], taken: Set<number>): ListingItem[] {
    const seen = new Set<number>();
    return items
        .filter((item) => {
            if (taken.has(item.id) || seen.has(item.id)) return false;
            seen.add(item.id);
            return item.status === "marketable";
        })
        .sort((a, b) => b.ratingCount - a.ratingCount);
}

/** The first words of a title, which one model's many designs share. */
export function productLine(title: string): string {
    return title
        .replace(/[\u200c،,()-]/g, " ")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4)
        .join(" ");
}

/** The candidates that pass a preset's title, rating and one-line-of-products limits, in their order. */
export function qualityCandidates(items: ListingItem[], quality: DemoShopQuality): ListingItem[] {
    const lines = new Map<string, number>();
    const prices = items.flatMap((item) => (item.sellingPrice ? [item.sellingPrice] : [])).sort((x, y) => x - y);
    const floor = prices[Math.floor(prices.length * quality.skipCheapest)] ?? 0;
    return items.filter((item) => {
        if (item.sellingPrice !== null && item.sellingPrice < floor) return false;
        if (quality.exclude.test(item.titleFa)) return false;
        if (item.ratingCount > 0 && item.ratingRate < quality.minRating) return false;
        const line = productLine(item.titleFa);
        const count = lines.get(line) ?? 0;
        lines.set(line, count + 1);
        return count < quality.maxPerLine;
    });
}

export async function crawlShop(fetcher: CrawlFetcher, source: ShopSource, options: CrawlOptions): Promise<CrawlResult> {
    const started = Date.now();
    const log = (message: string) => options.onProgress?.(message);
    const quotas = rootQuotas(options.preset.roots, options.count);

    /** 1. Listings, all roots in parallel (the API pool caps real concurrency). */
    const listings = new Map<string, ListingPage[]>();
    await mapConcurrent(options.preset.roots, options.preset.roots.length, async (root) => {
        const pages: ListingPage[] = [];
        const first = await source.listing(root.code, 1);
        if (first) pages.push(first);
        const wanted = Math.min(
            first?.totalPages ?? 1,
            listingPagesFor((quotas.get(root.code) ?? 0) * (options.preset.quality ? 5 : 1)),
        );
        const rest = await mapConcurrent(
            Array.from({ length: Math.max(0, wanted - 1) }, (_, i) => i + 2),
            4,
            (page) => source.listing(root.code, page),
        );
        for (const page of rest) if (page) pages.push(page);
        listings.set(root.code, pages);
    });
    log(
        `listings: ${[...listings.values()].reduce((n, pages) => n + pages.length, 0)} pages for ${options.preset.roots.length} categories`,
    );

    /** 2. Selection per root, in menu order so an item listed under two roots belongs to the first. */
    /** Lead photos picked so far, shared by every root. */
    const leadHashes: bigint[] = [];
    const taken = new Set<number>(options.preset.rejected);
    const queues = new Map<string, ListingItem[]>();
    for (const root of options.preset.roots) {
        const best = rankCandidates(
            (listings.get(root.code) ?? []).flatMap((page) => page.items),
            taken,
        );
        const ranked = options.preset.quality ? qualityCandidates(best, options.preset.quality) : best;
        for (const item of ranked) taken.add(item.id);
        queues.set(root.code, ranked);
    }

    /** 3. Pipeline: primary picks first, then reserves for roots that came up short. */
    const brandMemo = new Map<string, Promise<SourceBrand | null>>();
    const brandOf = (code: string) => {
        if (!brandMemo.has(code)) brandMemo.set(code, source.brand(code));
        return brandMemo.get(code)!;
    };
    const crawled: CrawledProduct[] = [];
    const picked = new Map<string, number>();
    const target = options.limit !== undefined ? Math.min(options.limit, options.count) : options.count;
    let done = 0;

    const crawlOne = async (root: string, item: ListingItem): Promise<CrawledProduct | null> => {
        if (fetcher.halted) return null;
        const found = await source.product(item.id);
        if (!found || found.variants.length === 0) return null;
        const quality = options.preset.quality;
        if (quality && (found.images.length < quality.minImages || quality.exclude.test(found.titleFa))) return null;
        const product = quality?.cleanMainPhoto ? await leadWithCleanPhoto(fetcher, found, quality, leadHashes) : found;
        if (!product) return null;
        const imageUrls = [
            ...product.images.slice(0, options.gallery),
            ...product.variants.flatMap((v) => (v.imageUrl ? [v.imageUrl] : [])),
            ...product.expertSections
                .flatMap((s) => s.blocks.flatMap((b) => (b.kind === "image" ? [b.url] : [])))
                .slice(0, options.expertImages),
        ];
        const [reviews, questions, brand, files] = await Promise.all([
            options.skipReviews ? Promise.resolve([]) : source.reviews(product.id, 1),
            options.skipReviews ? Promise.resolve([]) : source.questions(product.id, 1),
            product.brand && !product.brand.miscellaneous ? brandOf(product.brand.code) : Promise.resolve(null),
            downloadAll(fetcher, [...new Set(imageUrls)]),
        ]);
        if (brand?.logoUrl) {
            const logo = await fetcher.binary(brand.logoUrl, imageCachePath(brand.logoUrl), isImageBody);
            if (logo) files.set(brand.logoUrl, logo);
        }
        if (product.images.length > 0 && !files.has(product.images[0]!)) return null;
        return { root, product, reviews: reviews ?? [], questions: questions ?? [], brand: brand ?? product.brand, files };
    };

    /** Rounds at each root's own quota; a quality bar turns many candidates down, so it gets more. */
    const ownRounds = options.preset.quality ? 10 : 3;
    for (let round = 0; round < ownRounds + 2 && crawled.length < target && !fetcher.halted; round += 1) {
        /**
         * After its own rounds, a root that ran out of candidates (a small in-stock category) hands its
         * unfilled share to the roots that still have some, so the shop still reaches `count`.
         */
        if (round >= ownRounds) redistribute(quotas, picked, queues, target - crawled.length);
        const batch: Array<{ root: string; item: ListingItem }> = [];
        for (const root of options.preset.roots) {
            const quota = quotas.get(root.code) ?? 0;
            const need = quota - (picked.get(root.code) ?? 0);
            const queue = queues.get(root.code) ?? [];
            /** Over-pick slightly on later rounds: some products fail (no variants, removed). */
            const take = round === 0 ? need : Math.ceil(need * 1.3);
            for (const item of queue.splice(0, Math.max(0, take))) batch.push({ root: root.code, item });
        }
        /** Nothing left under the current quotas: jump to the redistribution rounds (or stop after them). */
        if (batch.length === 0) {
            if (round >= ownRounds) break;
            round = ownRounds - 1;
            continue;
        }
        await mapConcurrent(batch, options.productConcurrency, async ({ root, item }) => {
            if (crawled.length >= target) return;
            const quota = quotas.get(root) ?? 0;
            if ((picked.get(root) ?? 0) >= quota) return;
            const result = await crawlOne(root, item);
            done += 1;
            if (result && (picked.get(root) ?? 0) < quota && crawled.length < target) {
                crawled.push(result);
                picked.set(root, (picked.get(root) ?? 0) + 1);
            }
            if (done % 10 === 0 || crawled.length === target) {
                log(
                    `products ${crawled.length}/${target} · requests ${fetcher.stats.network} network / ${fetcher.stats.cached} cached · ${fetcher.requestsPerSecond().toFixed(2)} req/s · ${fetcher.stats.backoffs} back-offs`,
                );
            }
        });
    }

    const facets = new Map<string, SourceFacet[]>();
    for (const [code, pages] of listings) facets.set(code, pages[0]?.facets ?? []);
    return {
        products: crawled,
        roots: options.preset.roots.map((root) => ({
            code: root.code,
            titleFa: listings.get(root.code)?.[0]?.titleFa ?? null,
            quota: quotas.get(root.code) ?? 0,
            picked: picked.get(root.code) ?? 0,
            totalItems: listings.get(root.code)?.[0]?.totalItems ?? 0,
        })),
        facets,
        halted: fetcher.halted,
        seconds: (Date.now() - started) / 1000,
    };
}

/**
 * Move the share of roots with no candidates left onto roots that still have some (round-robin,
 * never more than a root's remaining candidates), so `missing` more products can still be found.
 */
export function redistribute(
    quotas: Map<string, number>,
    picked: Map<string, number>,
    queues: Map<string, unknown[]>,
    missing: number,
): void {
    const open = [...queues].filter(([, queue]) => queue.length > 0).map(([code]) => code);
    const pending = open.reduce((sum, code) => sum + Math.max(0, (quotas.get(code) ?? 0) - (picked.get(code) ?? 0)), 0);
    let extra = missing - pending;
    const room = new Map(
        open.map((code) => [
            code,
            (queues.get(code)?.length ?? 0) - Math.max(0, (quotas.get(code) ?? 0) - (picked.get(code) ?? 0)),
        ]),
    );
    while (extra > 0 && [...room.values()].some((n) => n > 0)) {
        for (const code of open) {
            if (extra <= 0) break;
            if ((room.get(code) ?? 0) <= 0) continue;
            quotas.set(code, (quotas.get(code) ?? 0) + 1);
            room.set(code, (room.get(code) ?? 0) - 1);
            extra -= 1;
        }
    }
}

/** The product with its first clean photo in front; `null` without one, or when it looks like a product already picked. */
async function leadWithCleanPhoto(
    fetcher: CrawlFetcher,
    product: ShopProduct,
    quality: DemoShopQuality,
    seen: bigint[],
): Promise<ShopProduct | null> {
    const photos = product.images.slice(0, quality.leadWithin ?? 5);
    const lead = await firstCleanPhoto(
        photos,
        (url) => fetcher.binary(url, imageCachePath(url), isImageBody),
        quality.plainTopCorners,
    );
    if (lead === null) return null;
    const file = await fetcher.binary(lead, imageCachePath(lead), isImageBody);
    const hash = file ? await photoHash(file) : null;
    if (hash !== null) {
        if (seen.some((other) => looksLike(hash, other))) return null;
        seen.push(hash);
    }
    return { ...product, images: [lead, ...product.images.filter((url) => url !== lead)] };
}

async function downloadAll(fetcher: CrawlFetcher, urls: string[]): Promise<Map<string, string>> {
    const files = new Map<string, string>();
    await Promise.all(
        urls.map(async (url) => {
            const path = await fetcher.binary(url, imageCachePath(url), isImageBody);
            if (path) files.set(url, path);
        }),
    );
    return files;
}

/**
 * Write the per-shop manifest (`<cache>/shops/<slug>/manifest.json`): what was fetched for every
 * product (archive paths, counts), the roots + quotas, the facets, and the fetch statistics.
 */
export async function writeManifest(fetcher: CrawlFetcher, preset: DemoShopPreset, result: CrawlResult): Promise<string> {
    const path = join(fetcher.cacheDir, "shops", preset.slug, "manifest.json");
    const manifest = {
        slug: preset.slug,
        source: preset.source,
        department: preset.department,
        generated_at: new Date().toISOString(),
        halted: result.halted,
        wall_seconds: Math.round(result.seconds),
        fetch: { ...fetcher.stats, requests_per_second: Number(fetcher.requestsPerSecond().toFixed(2)) },
        roots: result.roots,
        facets: Object.fromEntries(
            [...result.facets].map(([code, list]) => [
                code,
                list.map((f) => ({ key: f.key, title: f.title, options: f.options.length })),
            ]),
        ),
        products: result.products.map((p) => ({
            id: p.product.id,
            root: p.root,
            title_fa: p.product.titleFa,
            archive: {
                product: `api/product/${p.product.id}.json`,
                comments: p.reviews.length > 0 ? `api/comments/${p.product.id}/newest-page-1.json` : null,
                questions: p.questions.length > 0 ? `api/questions/${p.product.id}/page-1.json` : null,
                brand: p.brand ? `api/brand/${p.brand.code}.json` : null,
            },
            lead_image: p.product.images[0] ? imageCachePath(p.product.images[0]) : null,
            images_total: p.product.images.length,
            images_downloaded: p.files.size,
            videos: p.product.videos.map((v) => v.url),
            variants: p.product.variants.length,
            specs_rows: p.product.specs.reduce((n, g) => n + g.rows.length, 0),
            reviews: p.reviews.length,
            questions: p.questions.length,
            comments_total: p.product.commentsCount,
            questions_total: p.product.questionsCount,
        })),
    };
    await fs.mkdir(join(fetcher.cacheDir, "shops", preset.slug), { recursive: true });
    await writeFileAtomic(path, Buffer.from(JSON.stringify(manifest, null, 2)));
    return path;
}
