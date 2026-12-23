import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";

import { keyFromPublicUrl, MEDIA_DISK } from "#services/media_storage";
import type { ShopKind } from "#services/samples/sample_kinds";
import type { SeededBanner } from "#services/samples/sample_seeder";
import { ORDERED_PRODUCTS } from "#services/samples/shop/seed";
import {
    SAMPLE_REVIEWER_EMAIL,
    SNAPSHOT_FORMAT,
    type SampleShopSnapshot,
    type SnapshotRow,
    type SnapshotTable,
    snapshotTables,
} from "#services/samples/shop/snapshot";
import { publishSampleShop, shopFileKey } from "#services/samples/shop/store";

const MAX_PRODUCTS = 200;
const MAX_IMAGES = 4;
const MAX_REVIEWS = 6;
const PARALLEL_COPIES = 24;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The home's sections that show banners. */
const BANNER_SECTIONS: Record<string, SeededBanner["slot"]> = { d_hero: "hero", d_promo_tiles: "tile", d_pair_upper: "pair" };

interface DesignSlide {
    image?: { media_id: number };
    mobile_image?: { media_id: number };
    title?: { fa?: string };
    subtitle?: { fa?: string };
    cta?: { fa?: string };
    link?: { kind: string; id?: number };
}

/** A review to put in place of a product's, for a source shop whose own are somebody else's words. */
export interface WrittenReview {
    rating: number;
    body: string;
    likes: number;
    dislikes: number;
    recommended: boolean | null;
    createdAt: Date | null;
}

export interface TakeOptions {
    tenantId: number;
    kind: ShopKind;
    writeReviews?: (productId: number) => WrittenReview[];
    log?: (line: string) => void;
}

const idsOf = (rows: readonly SnapshotRow[], column = "id"): Set<number> =>
    new Set(
        rows
            .map((row) => row[column])
            .filter((id) => id !== null && id !== undefined)
            .map(Number),
    );

/**
 * Takes the snapshot new shops of `kind` are copied from: reads a finished shop, keeps what a new shop can
 * use (its customers, orders, coupons, pages and settings stay behind), copies the pictures to the shared
 * folder and puts it in force. Reads across tenants on the admin connection, so it is for operators only.
 */
export async function takeSampleShop({ tenantId, kind, writeReviews, log }: TakeOptions) {
    const admin = db.connection("postgres_admin");
    const now = new Date();
    const read = async (table: SnapshotTable, extra = "", order = "1"): Promise<SnapshotRow[]> => {
        const result = await admin.rawQuery<{ rows: Array<{ row: SnapshotRow }> }>(
            `SELECT to_jsonb(t) - 'tenant_id' AS row FROM "${table}" t WHERE t.tenant_id = ? ${extra} ORDER BY ${order}`,
            [tenantId],
        );
        return result.rows.map(({ row }) => row);
    };
    const tables = {} as Record<SnapshotTable, SnapshotRow[]>;
    for (const [table] of snapshotTables) {
        const where = [
            table.endsWith("_translations") ? "AND t.locale = 'fa'" : "",
            table === "products" ? "AND t.deleted_at IS NULL AND t.status = 'publish'" : "",
            table === "product_variations" ? "AND t.deleted_at IS NULL" : "",
            table === "product_reviews" ? "AND t.status = 'approved'" : "",
            table === "deals" ? "AND t.is_active AND t.starts_at <= now()" : "",
        ].join(" ");
        const order = { product_images: "t.product_id, t.position", products: "t.menu_order, t.id" }[table as string] ?? "1";
        tables[table] = await read(table, where, order);
    }

    tables.products = pickProducts(tables.products, tables.product_category_links);
    const products = idsOf(tables.products);
    const keep = (table: SnapshotTable, test: (row: SnapshotRow) => boolean) => {
        tables[table] = tables[table].filter(test);
    };
    for (const [table, spec] of snapshotTables) {
        for (const [column, target] of Object.entries(spec.refs ?? {})) {
            if (target === "products") keep(table, (row) => products.has(Number(row[column])));
        }
    }
    const perProduct = (table: SnapshotTable, max: number) => {
        const seen = new Map<number, number>();
        keep(table, (row) => {
            const count = (seen.get(Number(row.product_id)) ?? 0) + 1;
            seen.set(Number(row.product_id), count);
            return count <= max;
        });
    };
    perProduct("product_images", MAX_IMAGES);

    /** Only the groups a kept product is in, and the parents of its categories. */
    const categories = idsOf(tables.product_category_links, "category_id");
    const parentOf = new Map(tables.product_categories.map((row) => [Number(row.id), row.parent_id]));
    for (const id of categories) {
        const parent = parentOf.get(id);
        if (parent !== null && parent !== undefined) categories.add(Number(parent));
    }
    keep("product_categories", (row) => categories.has(Number(row.id)));
    const variations = idsOf(tables.product_variations);
    const used: Array<[SnapshotTable, Set<number>]> = [
        ["product_brands", idsOf(tables.product_brand_links, "brand_id")],
        ["product_tags", idsOf(tables.product_tag_links, "tag_id")],
        ["product_attributes", idsOf(tables.product_attribute_links, "attribute_id")],
    ];
    for (const [table, ids] of used) keep(table, (row) => ids.has(Number(row.id)));
    keep("product_variation_attributes", (row) => variations.has(Number(row.variation_id)));
    const links = idsOf(tables.product_attribute_links);
    keep("product_attribute_link_terms", (row) => links.has(Number(row.link_id)));
    const terms = new Set([
        ...idsOf(tables.product_attribute_link_terms, "term_id"),
        ...idsOf(tables.product_variation_attributes, "term_id"),
    ]);
    keep("product_attribute_terms", (row) => terms.has(Number(row.id)));
    for (const table of ["inventory_items", "deals"] as const)
        keep(table, (row) => row.variation_id === null || variations.has(Number(row.variation_id)));

    tables.product_reviews = writeReviews
        ? tables.products.flatMap((product) => written(tables.product_reviews, Number(product.id), writeReviews, now))
        : tables.product_reviews;
    perProduct("product_reviews", MAX_REVIEWS);
    for (const review of tables.product_reviews)
        Object.assign(review, { reviewer_email: SAMPLE_REVIEWER_EMAIL, verified: false, reply_body: null, replied_at: null });

    /** Offers end on different days after a shop opens, whenever that is. */
    for (const [index, deal] of tables.deals.entries())
        Object.assign(deal, {
            starts_at: new Date(now.getTime() - HOUR).toISOString(),
            ends_at: new Date(now.getTime() + (3 + index) * DAY).toISOString(),
        });
    for (const row of [...tables.products, ...tables.product_variations])
        Object.assign(row, { sale_starts_at: null, sale_ends_at: null });

    const banners = await homeBanners(tenantId, categories);
    const media = new Set([
        ...idsOf(tables.product_images, "media_id"),
        ...["product_categories", "product_brands", "product_variations", "collections"].flatMap((table) => [
            ...idsOf(tables[table as SnapshotTable], "image_media_id"),
        ]),
        ...banners.flatMap((banner) => (banner.phone_id === null ? [banner.media_id] : [banner.media_id, banner.phone_id])),
    ]);
    keep("media", (row) => media.has(Number(row.id)));
    const files = await sharePictures(kind, tables.media, log);

    /** Rows whose target stayed behind go too; an optional link to it is emptied by the copy. */
    for (const [table, spec] of snapshotTables) {
        for (const [column, target] of Object.entries(spec.refs ?? {})) {
            const present = idsOf(tables[target as SnapshotTable]);
            keep(table, (row) => row[column] === null || present.has(Number(row[column])));
        }
        for (const row of tables[table]) {
            for (const column of spec.omit ?? []) delete row[column];
            if (!spec.keyed) delete row.id;
            if (row.attributes) row.attributes = withoutImportNotes(row.attributes as Record<string, unknown>);
        }
    }

    const simple = tables.products.filter((row) => row.type === "simple" && row.regular_price !== null).length;
    if (simple < ORDERED_PRODUCTS)
        throw new Error(`the sample orders need ${ORDERED_PRODUCTS} simple products, the shop has ${simple}`);

    const snapshot: SampleShopSnapshot = { format: SNAPSHOT_FORMAT, taken_at: now.toISOString(), tables, banners };
    const { digest, bytes } = await publishSampleShop(kind, snapshot);
    const rows = Object.values(tables).reduce((sum, list) => sum + list.length, 0);
    return { digest, bytes, rows, files, products: tables.products.length, banners: banners.length };
}

/** All of them, or the best reviewed of every category in turn. */
function pickProducts(products: SnapshotRow[], links: SnapshotRow[]): SnapshotRow[] {
    if (products.length <= MAX_PRODUCTS) return products;
    const sizes = new Map<number, number>();
    for (const link of links) sizes.set(Number(link.category_id), (sizes.get(Number(link.category_id)) ?? 0) + 1);
    const home = new Map<number, number>();
    for (const link of links) {
        const [product, category] = [Number(link.product_id), Number(link.category_id)];
        const current = home.get(product);
        if (current === undefined || sizes.get(category)! < sizes.get(current)!) home.set(product, category);
    }
    const shelves = new Map<number, SnapshotRow[]>();
    for (const product of products.toSorted((a, b) => Number(b.review_count) - Number(a.review_count))) {
        const shelf = home.get(Number(product.id)) ?? 0;
        shelves.set(shelf, [...(shelves.get(shelf) ?? []), product]);
    }
    const picked = new Set<SnapshotRow>();
    for (let turn = 0; picked.size < MAX_PRODUCTS; turn += 1) {
        for (const shelf of shelves.values()) if (shelf[turn] && picked.size < MAX_PRODUCTS) picked.add(shelf[turn]);
    }
    return products.filter((product) => picked.has(product));
}

/** Our own words under the names the shop already has. */
function written(
    existing: readonly SnapshotRow[],
    productId: number,
    write: (productId: number) => WrittenReview[],
    now: Date,
): SnapshotRow[] {
    return write(productId).map((review, index) => {
        const signer = existing[(productId * 7 + index * 13) % existing.length]!;
        const at = (review.createdAt ?? now).toISOString();
        return {
            ...signer,
            product_id: productId,
            body: review.body,
            title: null,
            pros: [],
            cons: [],
            rating: review.rating,
            recommended: review.recommended,
            likes_count: review.likes,
            dislikes_count: review.dislikes,
            created_at: at,
            updated_at: at,
        };
    });
}

/** The banners of the shop's published home, in order. */
async function homeBanners(tenantId: number, categories: ReadonlySet<number>): Promise<SampleShopSnapshot["banners"]> {
    const row = await db
        .connection("postgres_admin")
        .from("storefront_designs as d")
        .join("storefront_design_versions as v", "v.id", "d.published_version_id")
        .where("d.tenant_id", tenantId)
        .select("v.document")
        .first();
    if (!row) return [];
    const sections = row.document.pages.home.zones.main as Array<{ id: string; settings: { slides?: DesignSlide[] } }>;
    return sections.flatMap(({ id, settings }) => {
        const slot = BANNER_SECTIONS[id];
        if (!slot) return [];
        return (settings.slides ?? [])
            .filter((slide) => slide.image)
            .map((slide) => ({
                slot,
                title: slide.title?.fa ?? "",
                subtitle: slide.subtitle?.fa ?? null,
                cta: slide.cta?.fa ?? null,
                category_id:
                    slide.link?.kind === "category" && categories.has(Number(slide.link.id)) ? Number(slide.link.id) : null,
                media_id: slide.image!.media_id,
                phone_id: slide.mobile_image?.media_id ?? null,
            }));
    });
}

/** Copies the pictures into the shared folder and leaves each media row with its file names only. */
async function sharePictures(kind: ShopKind, media: SnapshotRow[], log?: (line: string) => void): Promise<number> {
    const disk = drive.use(MEDIA_DISK);
    const there = new Set<string>();
    /** The bucket answers a thousand names at a time. */
    let paginationToken: string | undefined;
    do {
        const page = await disk.listAll(shopFileKey(kind, ""), { recursive: true, paginationToken });
        for (const entry of page.objects) if (entry.isFile) there.add((entry as { key: string }).key);
        paginationToken = page.paginationToken;
    } while (paginationToken);
    const copies: Array<[from: string, to: string]> = [];
    const share = (url: string): string => {
        const key = keyFromPublicUrl(url);
        if (!key) throw new Error(`${url} is not in the media bucket`);
        const name = key.split("/").at(-1)!;
        const to = shopFileKey(kind, name);
        if (key !== to && !there.has(to)) copies.push([key, to]);
        return name;
    };
    for (const row of media) {
        const { variants = {} } = row.attributes as { variants?: Record<string, { url: string }> };
        row.url = share(String(row.url));
        row.attributes = {
            variants: Object.fromEntries(
                Object.entries(variants).map(([name, variant]) => [name, { ...variant, url: share(variant.url) }]),
            ),
        };
    }
    log?.(`${media.length} pictures, ${copies.length} files to copy`);
    const queue = copies.slice();
    await Promise.all(
        Array.from({ length: PARALLEL_COPIES }, async () => {
            for (let copy = queue.pop(); copy; copy = queue.pop()) await disk.copy(copy[0], copy[1]);
        }),
    );
    return copies.length;
}

/** What the importer noted for itself. */
function withoutImportNotes(attributes: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(attributes).filter(([key]) => !key.startsWith("dev_demo")));
}
