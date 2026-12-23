import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import type { SampleRecordKind } from "#services/samples/sample_kinds";
import { currentTrx } from "#services/tenant_context";

/** The kinds a merchant can edit, and so make their own. */
export type EditableSampleKind = Exclude<SampleRecordKind, "order" | "media">;

export function isEditableSample(kind: SampleRecordKind): kind is EditableSampleKind {
    return kind in SQL;
}

/** Rows as a canonical JSON array: `jsonb` sorts its keys, and `order` fixes the row order. */
function rows(select: string, from: string, order: string): string {
    return `(SELECT coalesce(jsonb_agg(jsonb_build_array(${select}) ORDER BY ${order}), '[]'::jsonb) FROM ${from})`;
}

/**
 * What a merchant can change on a product. Left out on purpose: `deleted_at` (a trashed sample is
 * still a sample), `menu_order` (dragging one product renumbers its neighbours), timestamps, review
 * counters, and the stock quantity an order moved; a manual stock change counts through its
 * `adjustment` movement.
 */
const PRODUCT_SQL = `
    SELECT p.id, jsonb_build_array(
        p.type, p.sku, p.global_unique_id, p.gtin, p.status, p.catalog_visibility, p.featured, p.virtual, p.downloadable,
        p.regular_price, p.sale_price, extract(epoch FROM p.sale_starts_at), extract(epoch FROM p.sale_ends_at),
        p.tax_class_id, p.tax_status, p.shipping_class_id, p.weight_grams, p.length_mm, p.width_mm, p.height_mm,
        p.sold_individually, p.reviews_allowed, p.external_url, p.pos_available, p.default_variation_id, p.attributes,
        ${rows(
            "t.locale, t.name, t.slug, t.description, t.short_description, t.purchase_note, t.external_button_text, t.key_features, t.warranty",
            "product_translations t WHERE t.product_id = p.id",
            "t.locale",
        )},
        ${rows("i.media_id", "product_images i WHERE i.product_id = p.id", "i.position, i.id")},
        ${rows("l.category_id", "product_category_links l WHERE l.product_id = p.id", "l.category_id")},
        ${rows("l.tag_id", "product_tag_links l WHERE l.product_id = p.id", "l.tag_id")},
        ${rows("l.brand_id", "product_brand_links l WHERE l.product_id = p.id", "l.brand_id")},
        ${rows("l.attribute_id", "product_attribute_links l WHERE l.product_id = p.id", "l.attribute_id")},
        ${rows("l.related_product_id", "product_cross_sells l WHERE l.product_id = p.id", "l.related_product_id")},
        ${rows("l.related_product_id", "product_upsells l WHERE l.product_id = p.id", "l.related_product_id")},
        ${rows("d.media_id", "product_downloads d WHERE d.product_id = p.id", "d.id")},
        (SELECT count(*) FROM product_custom_attributes c WHERE c.product_id = p.id),
        (SELECT count(*) FROM product_variations v WHERE v.product_id = p.id),
        ${rows(
            "n.variation_id, n.manage_stock, n.backorders, n.low_stock_threshold",
            "inventory_items n WHERE n.product_id = p.id",
            "n.id",
        )},
        (SELECT count(*) FROM inventory_movements m JOIN inventory_items n ON n.id = m.inventory_item_id
          WHERE n.product_id = p.id AND m.kind = 'adjustment')
    ) AS doc
    FROM products p WHERE p.id = ANY(?::bigint[])`;

const CATEGORY_SQL = `
    SELECT c.id, jsonb_build_array(
        c.parent_id, c.display, c.image_media_id, c.icon, c.attributes,
        ${rows(
            "t.locale, t.name, t.slug, t.description",
            "product_category_translations t WHERE t.category_id = c.id",
            "t.locale",
        )}
    ) AS doc
    FROM product_categories c WHERE c.id = ANY(?::bigint[])`;

const CUSTOMER_SQL = `
    SELECT c.id, jsonb_build_array(
        c.user_id, c.first_name, c.last_name, c.phone, c.country_default, c.status, c.birth_date, c.gender, c.attributes,
        ${rows(
            "a.kind, a.first_name, a.last_name, a.address_line_1, a.address_line_2, a.city, a.region_id, a.postcode, a.plaque, a.unit, a.phone",
            "customer_addresses a WHERE a.customer_id = c.id",
            "a.id",
        )},
        (SELECT count(*) FROM customer_notes n WHERE n.customer_id = c.id)
    ) AS doc
    FROM customers c WHERE c.id = ANY(?::bigint[])`;

const BRAND_SQL = `
    SELECT b.id, jsonb_build_array(b.image_media_id, b.attributes,
        ${rows("t.locale, t.name, t.slug, t.description", "product_brand_translations t WHERE t.brand_id = b.id", "t.locale")}
    ) AS doc
    FROM product_brands b WHERE b.id = ANY(?::bigint[])`;

const TAG_SQL = `
    SELECT g.id, jsonb_build_array(g.attributes,
        ${rows("t.locale, t.name, t.slug, t.description", "product_tag_translations t WHERE t.tag_id = g.id", "t.locale")}
    ) AS doc
    FROM product_tags g WHERE g.id = ANY(?::bigint[])`;

/** With its terms: adding a size or renaming one is an edit of the attribute. */
const ATTRIBUTE_SQL = `
    SELECT a.id, jsonb_build_array(a.code, a.order_by, a.has_archives, a.attributes,
        ${rows("t.locale, t.name", "product_attribute_translations t WHERE t.attribute_id = a.id", "t.locale")},
        ${rows(
            "m.id, m.attributes, t.locale, t.name, t.slug",
            `product_attribute_terms m LEFT JOIN product_attribute_term_translations t ON t.term_id = m.id
              WHERE m.attribute_id = a.id`,
            "m.id, t.locale",
        )}
    ) AS doc
    FROM product_attributes a WHERE a.id = ANY(?::bigint[])`;

/** Without its products: a deleted sample leaves it by itself. */
const COLLECTION_SQL = `
    SELECT c.id, jsonb_build_array(c.slug, c.type, c.rules, c.image_media_id, c.is_public, c.show_on_home,
        ${rows("t.locale, t.title, t.description", "collection_translations t WHERE t.collection_id = c.id", "t.locale")}
    ) AS doc
    FROM collections c WHERE c.id = ANY(?::bigint[])`;

const SQL: Record<EditableSampleKind, string> = {
    product: PRODUCT_SQL,
    category: CATEGORY_SQL,
    customer: CUSTOMER_SQL,
    brand: BRAND_SQL,
    tag: TAG_SQL,
    attribute: ATTRIBUTE_SQL,
    collection: COLLECTION_SQL,
};

/**
 * The fingerprint of each row as the database holds it now. Seeding and every later comparison run
 * this same statement, so a type or trigger difference never looks like an edit. Missing rows are
 * absent from the map.
 */
export async function sampleFingerprints(
    kind: EditableSampleKind,
    ids: readonly number[],
    trx: TransactionClientContract = currentTrx(),
): Promise<Map<number, string>> {
    if (ids.length === 0) return new Map();
    const result = await trx.rawQuery<{ rows: Array<{ id: string | number; fingerprint: string }> }>(
        `SELECT f.id, encode(sha256(convert_to(f.doc::text, 'UTF8')), 'hex') AS fingerprint FROM (${SQL[kind]}) f`,
        [ids.map(String)] as never,
    );
    return new Map(result.rows.map((row) => [Number(row.id), row.fingerprint]));
}
