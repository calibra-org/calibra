import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";

/**
 * LOCAL-DEV ONLY. Read-only client for the public JSON API digikala.com's own web app calls, used by
 * `node ace dev:demo-catalog-images` to give the local demo catalog real product photos. Never
 * imported by request-serving code and never run in production (see `./guard.ts`).
 *
 * Endpoints (confirmed 2026-11-29 from the site's own network traffic):
 *
 *   GET https://api.digikala.com/discovery/api/v2/search?q=<text>&page=1
 *       → `data.widgets[].data.widgets[]` items of `type: "product"` (title, main image, price)
 *   GET https://api.digikala.com/product/v1/products/<id>/
 *       → `data.product` (gallery `images.list`, brand, English title, price)
 *
 * Prices in both are **Rial** (the site renders them ÷10 as Toman), so they map 1:1 onto Calibra's
 * Rial minor units. Images live on `dkstatics-public.digikala.com/digikala-products/<hash>.jpg`; the
 * `?x-oss-process=…` query is the CDN's resize directive — {@link productImageUrl} strips whatever
 * size the API returned and asks for one fixed edge.
 *
 * **Politeness**: requests are strictly sequential with `delayMs` (default 1.5s) between network
 * hits, failures are skipped (never retried in a loop), and every response — JSON and image bytes —
 * is cached on disk so a re-run makes no network calls. No cookies, no login, GET only.
 */

export const DIGIKALA_API_BASE = "https://api.digikala.com";
const IMAGE_HOST = "dkstatics-public.digikala.com";
const IMAGE_PATH_PREFIX = "/digikala-products/";

/** A browser UA — the API answers plain GETs, it just expects a browser-shaped client. */
const BROWSER_USER_AGENT =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Images bigger than this are refused (the CDN serves ~100–300 KB at 1000px). */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** One search hit or product page, reduced to what the matcher and the realistic mode need. */
export interface DigikalaProduct {
    id: number;
    titleFa: string;
    titleEn: string | null;
    /** Brand name as Digikala's data layer spells it (Persian), when known. */
    brandFa: string | null;
    /** Main image, normalised by {@link productImageUrl}; `null` when the hit has none. */
    imageUrl: string | null;
    /** Current selling price in Rial, `null` when the product is unavailable. */
    sellingPrice: number | null;
    /** List price (before discount) in Rial. */
    rrpPrice: number | null;
    /** Position in the search response (0 = most relevant). */
    rank: number;
}

/** The product-page view: everything above plus the gallery and the structured brand. */
export interface DigikalaProductDetail extends DigikalaProduct {
    /** Main image first, then the gallery, de-duplicated, normalised. */
    images: string[];
    brand: { code: string; titleFa: string | null; titleEn: string | null; miscellaneous: boolean } | null;
}

export function searchUrl(query: string, page = 1): string {
    return `${DIGIKALA_API_BASE}/discovery/api/v2/search?q=${encodeURIComponent(query)}&page=${page}`;
}

export function productUrl(id: number): string {
    return `${DIGIKALA_API_BASE}/product/v1/products/${id}/`;
}

/**
 * Normalise a Digikala product image URL to one fixed size: drop whatever resize query the API
 * attached (`?x-oss-process=image/resize,m_lfit,h_600,w_600/quality,q_90`) and request `edge`px on
 * the longest side as JPEG q90 — the media pipeline re-encodes to WebP anyway. Anything that is not
 * a product image on Digikala's static CDN returns `null` (banners, brand logos, foreign hosts).
 */
export function productImageUrl(raw: unknown, edge = 1000): string | null {
    if (typeof raw !== "string" || raw.length === 0) return null;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    if (url.hostname !== IMAGE_HOST || !url.pathname.startsWith(IMAGE_PATH_PREFIX)) return null;
    if (!/\.(jpe?g|png|webp)$/i.test(url.pathname)) return null;
    return `https://${IMAGE_HOST}${url.pathname}?x-oss-process=image/resize,m_lfit,h_${edge},w_${edge}/quality,q_90`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asPositiveInt(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

/** First URL of an `{ url: [..] }` image object. */
function firstImage(image: unknown): string | null {
    const urls = asRecord(image)?.url;
    return Array.isArray(urls) ? productImageUrl(urls[0]) : null;
}

/** Shared mapping of a product object (search hit or product page) onto {@link DigikalaProduct}. */
function toProduct(raw: Record<string, unknown>, rank: number): DigikalaProduct | null {
    const id = asPositiveInt(raw.id);
    const titleFa = asString(raw.title_fa);
    if (id === null || titleFa === null) return null;
    /** `default_variant` is `[]` (not an object) for unavailable products. */
    const price = asRecord(asRecord(raw.default_variant)?.price);
    return {
        id,
        titleFa,
        titleEn: asString(raw.title_en),
        brandFa: asString(asRecord(raw.data_layer)?.brand) ?? asString(asRecord(raw.brand)?.title_fa),
        imageUrl: firstImage(asRecord(raw.images)?.main),
        sellingPrice: asPositiveInt(price?.selling_price),
        rrpPrice: asPositiveInt(price?.rrp_price),
        rank,
    };
}

/** Product hits of a `discovery/api/v2/search` response, in relevance order. Unknown shapes → `[]`. */
export function parseSearchResponse(json: unknown): DigikalaProduct[] {
    const outer = asRecord(asRecord(json)?.data)?.widgets;
    if (!Array.isArray(outer)) return [];
    const out: DigikalaProduct[] = [];
    for (const widget of outer) {
        const items = asRecord(asRecord(widget)?.data)?.widgets;
        if (!Array.isArray(items)) continue;
        for (const item of items) {
            const record = asRecord(item);
            if (record?.type !== "product") continue;
            const data = asRecord(record.data);
            const product = data ? toProduct(data, out.length) : null;
            if (product) out.push(product);
        }
    }
    return out;
}

/** A `product/v1/products/<id>/` response, or `null` when it is not a product payload. */
export function parseProductResponse(json: unknown): DigikalaProductDetail | null {
    const raw = asRecord(asRecord(asRecord(json)?.data)?.product);
    const product = raw ? toProduct(raw, 0) : null;
    if (!raw || !product) return null;

    const images: string[] = [];
    const push = (url: string | null) => {
        if (url !== null && !images.includes(url)) images.push(url);
    };
    const imageBlock = asRecord(raw.images);
    push(product.imageUrl);
    if (Array.isArray(imageBlock?.list)) for (const entry of imageBlock.list) push(firstImage(entry));

    const brand = asRecord(raw.brand);
    const code = asString(brand?.code);
    return {
        ...product,
        imageUrl: images[0] ?? null,
        images,
        brand:
            brand && code
                ? {
                      code,
                      titleFa: asString(brand.title_fa),
                      titleEn: asString(brand.title_en),
                      miscellaneous: brand.is_miscellaneous === true || code === "miscellaneous",
                  }
                : null,
    };
}

export interface DigikalaClientOptions {
    /** Root of the local cache (outside the repo). JSON under `api/`, image bytes under `images/`. */
    cacheDir: string;
    /** Minimum pause between two network requests. */
    delayMs: number;
    /** Ignore cached responses (they are still rewritten). */
    refresh?: boolean;
    /** Test seam — defaults to the global `fetch`. */
    fetchImpl?: typeof fetch;
    /** Receives one line per skipped request (HTTP error, timeout, non-image body). */
    onFailure?: (message: string) => void;
}

/**
 * Cached, rate-limited reader for the endpoints above. Every method returns `null` on any failure
 * (logged through `onFailure`) — the caller skips that product and moves on.
 */
export class DigikalaClient {
    readonly stats = { network: 0, cached: 0, failed: 0 };
    private lastRequestAt = 0;

    constructor(private readonly options: DigikalaClientOptions) {}

    /** Search hits for `query` (first page), or `null` when the request failed. */
    async search(query: string): Promise<DigikalaProduct[] | null> {
        const json = await this.json(searchUrl(query), join("api", "search", `${sha1(query)}.json`));
        return json === null ? null : parseSearchResponse(json);
    }

    /** The product page for `id`, or `null` when the request failed / was not a product. */
    async product(id: number): Promise<DigikalaProductDetail | null> {
        const json = await this.json(productUrl(id), join("api", "product", `${id}.json`));
        return json === null ? null : parseProductResponse(json);
    }

    /**
     * Download (or reuse) one product image; resolves to the cached file's absolute path. Only URLs
     * that passed {@link productImageUrl} are fetched.
     */
    async image(url: string): Promise<string | null> {
        if (productImageUrl(url) === null) return null;
        const path = join(this.options.cacheDir, "images", `${sha1(url)}.jpg`);
        if (!this.options.refresh && (await exists(path))) {
            this.stats.cached += 1;
            return path;
        }
        const response = await this.request(url);
        if (response === null) return null;
        const type = response.headers.get("content-type") ?? "";
        const bytes = Buffer.from(await response.arrayBuffer());
        /** Some older CDN objects are served as `*\/octet-stream`; accept them when the bytes are a raster. */
        if (
            !(type.startsWith("image/") || looksLikeRaster(bytes)) ||
            bytes.byteLength === 0 ||
            bytes.byteLength > MAX_IMAGE_BYTES
        ) {
            this.fail(`image ${url}: unexpected body (${type || "no content-type"}, ${bytes.byteLength} bytes)`);
            return null;
        }
        await writeFileAtomic(path, bytes);
        return path;
    }

    private async json(url: string, relativePath: string): Promise<unknown> {
        const path = join(this.options.cacheDir, relativePath);
        if (!this.options.refresh && (await exists(path))) {
            try {
                const cached: unknown = JSON.parse(await fs.readFile(path, "utf8"));
                this.stats.cached += 1;
                return cached;
            } catch {
                /** A corrupt cache entry is refetched below. */
            }
        }
        const response = await this.request(url);
        if (response === null) return null;
        let body: unknown;
        try {
            body = await response.json();
        } catch {
            this.fail(`${url}: response is not JSON`);
            return null;
        }
        await writeFileAtomic(path, Buffer.from(JSON.stringify(body)));
        return body;
    }

    /** One polite GET: waits out the inter-request delay, 20s timeout, non-2xx → `null`. */
    private async request(url: string): Promise<Response | null> {
        const wait = this.lastRequestAt + this.options.delayMs - Date.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        this.stats.network += 1;
        try {
            const response = await (this.options.fetchImpl ?? fetch)(url, {
                headers: {
                    "user-agent": BROWSER_USER_AGENT,
                    accept: "application/json, image/*;q=0.9, */*;q=0.5",
                    "accept-language": "fa-IR,fa;q=0.9,en;q=0.6",
                },
                signal: AbortSignal.timeout(20_000),
            });
            if (!response.ok) {
                this.fail(`${url}: HTTP ${response.status}`);
                return null;
            }
            return response;
        } catch (error) {
            this.fail(`${url}: ${(error as Error).message}`);
            return null;
        } finally {
            this.lastRequestAt = Date.now();
        }
    }

    private fail(message: string): void {
        this.stats.failed += 1;
        this.options.onFailure?.(message);
    }
}

/** JPEG, PNG or WebP magic bytes. */
export function looksLikeRaster(bytes: Buffer): boolean {
    if (bytes.length < 12) return false;
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
    if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true;
    return bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP";
}

function sha1(input: string): string {
    return createHash("sha1").update(input).digest("hex");
}

async function exists(path: string): Promise<boolean> {
    try {
        await fs.access(path);
        return true;
    } catch {
        return false;
    }
}

async function writeFileAtomic(path: string, bytes: Buffer): Promise<void> {
    await fs.mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    await fs.writeFile(tmp, bytes);
    await fs.rename(tmp, path);
}
