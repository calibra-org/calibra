import type { SeededBanner } from "#services/samples/sample_seeder";

/**
 * The full sample shop of a kind, as `samples:snapshot` takes it from a finished shop and
 * `seedSampleShop` copies it into a new one (`docs/samples.md`, "The sample shops").
 *
 * Rows are kept per table under the source's own ids; {@link SNAPSHOT_TABLES} says which columns hold ids
 * of another table, so a copy can give every row a fresh one. Raise {@link SNAPSHOT_FORMAT} when a change
 * to the schema makes older snapshots unusable: they are then ignored until taken again.
 */
export const SNAPSHOT_FORMAT = 1;

export type SnapshotRow = Record<string, unknown>;

export interface SampleShopSnapshot {
    format: number;
    /** When it was taken (ISO): every date in a copy moves by the time since. */
    taken_at: string;
    tables: Partial<Record<SnapshotTable, SnapshotRow[]>>;
    /** The home's banners, in order. `category_id`, `media_id` and `phone_id` are the source's ids. */
    banners: Array<SeededBanner & { media_id: number }>;
}

interface TableSpec {
    /** Whether other rows name this one, so it needs its id before it is written. */
    keyed?: boolean;
    /** Columns that hold an id, by the table it belongs to. */
    refs?: Record<string, string>;
    /** Columns the database works out by itself, or that must not be carried over. */
    omit?: readonly string[];
}

const PRODUCT = { product_id: "products" };

/** In the order they are written: a table comes after the ones it names. */
export const SNAPSHOT_TABLES = {
    media: { keyed: true, omit: ["folder_id", "uploaded_by_user_id"] },
    product_categories: { keyed: true, refs: { parent_id: "product_categories", image_media_id: "media" } },
    product_category_translations: { refs: { category_id: "product_categories" } },
    product_brands: { keyed: true, refs: { image_media_id: "media" } },
    product_brand_translations: { refs: { brand_id: "product_brands" } },
    product_tags: { keyed: true },
    product_tag_translations: { refs: { tag_id: "product_tags" } },
    product_attributes: { keyed: true },
    product_attribute_translations: { refs: { attribute_id: "product_attributes" } },
    product_attribute_terms: { keyed: true, refs: { attribute_id: "product_attributes" } },
    product_attribute_term_translations: { refs: { term_id: "product_attribute_terms" } },
    /** `default_variation_id` points forward, so it is written once the variations are in. */
    products: {
        keyed: true,
        omit: ["tax_class_id", "shipping_class_id", "current_price", "review_count", "rating_average", "stock_status"],
    },
    product_translations: { refs: PRODUCT },
    product_images: { refs: { ...PRODUCT, media_id: "media" } },
    product_category_links: { refs: { ...PRODUCT, category_id: "product_categories" } },
    product_brand_links: { refs: { ...PRODUCT, brand_id: "product_brands" } },
    product_tag_links: { refs: { ...PRODUCT, tag_id: "product_tags" } },
    product_attribute_links: { keyed: true, refs: { ...PRODUCT, attribute_id: "product_attributes" } },
    product_attribute_link_terms: { refs: { link_id: "product_attribute_links", term_id: "product_attribute_terms" } },
    product_custom_attributes: { refs: PRODUCT },
    product_cross_sells: { refs: { ...PRODUCT, related_product_id: "products" } },
    product_upsells: { refs: { ...PRODUCT, related_product_id: "products" } },
    product_variations: { keyed: true, refs: { ...PRODUCT, image_media_id: "media" }, omit: ["tax_class_id"] },
    product_variation_attributes: {
        refs: { variation_id: "product_variations", attribute_id: "product_attributes", term_id: "product_attribute_terms" },
    },
    inventory_items: { refs: { ...PRODUCT, variation_id: "product_variations" }, omit: ["location_id"] },
    product_reviews: { refs: PRODUCT, omit: ["customer_id", "reply_author_user_id"] },
    deals: { refs: { ...PRODUCT, variation_id: "product_variations" } },
    collections: { keyed: true, refs: { image_media_id: "media" } },
    collection_translations: { refs: { collection_id: "collections" } },
    collection_products: { refs: { ...PRODUCT, collection_id: "collections" } },
} as const satisfies Record<string, TableSpec>;

export type SnapshotTable = keyof typeof SNAPSHOT_TABLES;

export const snapshotTables = Object.entries(SNAPSHOT_TABLES) as Array<[SnapshotTable, TableSpec]>;

/** The id lists of a rule collection, by the table they belong to. */
export const RULE_REFS: Record<string, SnapshotTable> = {
    category_ids: "product_categories",
    brand_ids: "product_brands",
    tag_ids: "product_tags",
    attribute_term_ids: "product_attribute_terms",
};

/** The address every review of a sample shop is signed with: nobody wrote them, so they leave with the samples. */
export const SAMPLE_REVIEWER_EMAIL = "reviewer@samples.raayti.invalid";
