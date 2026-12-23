import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { mediaUsageCounts } from "#services/media_references";
import { type EditableSampleKind, sampleFingerprints } from "#services/samples/sample_fingerprints";
import { SAMPLE_ORDER_SOURCE } from "#services/samples/sample_kinds";
import { SAMPLE_REVIEWER_EMAIL } from "#services/samples/shop/snapshot";
import { currentTenantId, currentTrx } from "#services/tenant_context";

const bigints = (ids: readonly number[]): string[] => ids.map(String);

async function pluckIds(trx: TransactionClientContract, sql: string, bindings: unknown[]): Promise<Set<number>> {
    const result = await trx.rawQuery<{ rows: Array<{ id: string | number }> }>(sql, bindings as never);
    return new Set(result.rows.map((row) => Number(row.id)));
}

/** The marked rows of a kind that still are exactly what was seeded. */
export async function untouchedSampleIds(
    kind: EditableSampleKind,
    ids?: readonly number[],
): Promise<{ untouched: number[]; edited: number[] }> {
    const trx = currentTrx();
    const query = trx
        .from("sample_records")
        .where("tenant_id", String(currentTenantId()))
        .where("entity_kind", kind)
        .select("entity_id", "fingerprint");
    if (ids) query.whereIn("entity_id", bigints(ids));
    const markers = (await query) as Array<{ entity_id: string | number; fingerprint: string | null }>;
    const current = await sampleFingerprints(
        kind,
        markers.map((marker) => Number(marker.entity_id)),
        trx,
    );
    const untouched: number[] = [];
    const edited: number[] = [];
    for (const marker of markers) {
        const id = Number(marker.entity_id);
        const fingerprint = current.get(id);
        if (fingerprint === undefined) continue;
        (fingerprint === marker.fingerprint ? untouched : edited).push(id);
    }
    return { untouched, edited };
}

const ENTITY_TABLES: Record<EditableSampleKind, string> = {
    product: "products",
    category: "product_categories",
    customer: "customers",
    brand: "product_brands",
    tag: "product_tags",
    attribute: "product_attributes",
    collection: "collections",
};

/**
 * Locks the marked rows of a kind, then their markers, before anything is compared: an edit that is
 * being saved right now commits first, so the comparison sees it and keeps the item. The markers are
 * locked too because a save that only touches translations never writes the entity's own row.
 */
async function lockSamples(kind: EditableSampleKind): Promise<void> {
    const trx = currentTrx();
    const tenantId = String(currentTenantId());
    await trx.rawQuery(
        `SELECT e.id FROM ${ENTITY_TABLES[kind]} e
          WHERE e.id IN (SELECT entity_id FROM sample_records WHERE tenant_id = ? AND entity_kind = ?)
          ORDER BY e.id FOR UPDATE`,
        [tenantId, kind],
    );
    await trx.rawQuery(
        "SELECT entity_id FROM sample_records WHERE tenant_id = ? AND entity_kind = ? ORDER BY entity_id FOR UPDATE",
        [tenantId, kind],
    );
}

/** Hard-deletes every sample order of the current shop. */
export async function deleteSampleOrders(): Promise<number> {
    const trx = currentTrx();
    const rows = (await trx
        // oxlint-disable-next-line raayti/orders-listed-scope -- sample orders only, the ones the seeder made
        .from("orders")
        .where({ tenant_id: String(currentTenantId()), created_via: SAMPLE_ORDER_SOURCE })
        .select("id")) as Array<{ id: string | number }>;
    const ids = rows.map((row) => String(row.id));
    if (ids.length > 0) {
        /** The only children that do not go with the order; a read-only order has none of its own. */
        await trx.from("order_documents").whereIn("order_id", ids).delete();
        await trx.from("coupon_redemptions").whereIn("order_id", ids).delete();
        // oxlint-disable-next-line raayti/orders-listed-scope -- the sample orders selected above
        await trx.from("orders").whereIn("id", ids).delete();
    }
    await trx.from("sample_records").where("tenant_id", String(currentTenantId())).where("entity_kind", "order").delete();
    return ids.length;
}

/**
 * Hard-deletes the sample customers nobody edited and nothing real points at (an order, an invoice, a
 * coupon use, a merge). Call after {@link deleteSampleOrders}. Returns the deleted ids; the kept ones
 * lose their marker, they are the merchant's now.
 */
export async function deleteSampleCustomers(): Promise<number[]> {
    const trx = currentTrx();
    await lockSamples("customer");
    const { untouched } = await untouchedSampleIds("customer");
    const used = await pluckIds(
        trx,
        // oxlint-disable-next-line raayti/orders-listed-scope -- any order at all keeps the customer row its foreign key needs
        `SELECT c.id FROM customers c WHERE c.id = ANY(?::bigint[]) AND (
            EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)
            OR EXISTS (SELECT 1 FROM sales_invoices s WHERE s.customer_id = c.id)
            OR EXISTS (SELECT 1 FROM coupon_redemptions r WHERE r.customer_id = c.id)
            OR EXISTS (SELECT 1 FROM return_requests q WHERE q.customer_id = c.id)
            OR EXISTS (SELECT 1 FROM customer_merge_history m WHERE m.primary_customer_id = c.id))`,
        [bigints(untouched)],
    );
    const doomed = untouched.filter((id) => !used.has(id));
    if (doomed.length > 0) await trx.from("customers").whereIn("id", bigints(doomed)).delete();
    await trx.from("sample_records").where("tenant_id", String(currentTenantId())).where("entity_kind", "customer").delete();
    return doomed;
}

/**
 * Hard-deletes the sample products nobody edited, trashed ones included (their slugs would stay taken
 * otherwise). One that a real order or a sales document names is kept, so no sale loses its product.
 * A checkout that was never submitted is not a sale: it keeps the name snapshot. One that a coupon is
 * limited to is kept too: without it the coupon would apply to the whole shop.
 */
export async function deleteSampleProducts(): Promise<{ deleted: number[]; kept: number }> {
    const trx = currentTrx();
    await lockSamples("product");
    const { untouched, edited } = await untouchedSampleIds("product");
    const used = await pluckIds(
        trx,
        // oxlint-disable-next-line raayti/orders-listed-scope -- an unpaid document order also keeps its product
        `SELECT li.product_id AS id FROM order_line_items li JOIN orders o ON o.id = li.order_id
          WHERE li.product_id = ANY(?::bigint[]) AND o.created_via <> '${SAMPLE_ORDER_SOURCE}'
            AND NOT (o.created_via = 'checkout' AND o.status = 'draft')
         UNION
         SELECT product_id FROM sales_invoice_lines WHERE product_id = ANY(?::bigint[])
         UNION
         SELECT product_id FROM coupon_product_constraints WHERE mode = 'include' AND product_id = ANY(?::bigint[])`,
        [bigints(untouched), bigints(untouched), bigints(untouched)],
    );
    const deleted = untouched.filter((id) => !used.has(id));
    if (deleted.length > 0) {
        const ids = bigints(deleted);
        /** The two references that refuse a delete; everything else goes with the product. */
        await trx
            .from("inventory_movements")
            .whereIn("inventory_item_id", trx.from("inventory_items").whereIn("product_id", ids).select("id"))
            .delete();
        await trx.from("cart_items").whereIn("product_id", ids).delete();
        await trx.from("products").whereIn("id", ids).delete();
    }
    return { deleted, kept: edited.length + used.size };
}

/** Hard-deletes the sample categories nobody edited that hold no product or subcategory any more and limit no coupon. */
export async function deleteSampleCategories(): Promise<{ deleted: number[]; kept: number }> {
    const trx = currentTrx();
    await lockSamples("category");
    const { untouched, edited } = await untouchedSampleIds("category");
    const deleted: number[] = [];
    let left = untouched;
    /** From the leaves up: a parent is empty once its subcategories are gone. */
    for (;;) {
        const used = await pluckIds(
            trx,
            `SELECT c.id FROM product_categories c WHERE c.id = ANY(?::bigint[]) AND (
                EXISTS (SELECT 1 FROM product_category_links l WHERE l.category_id = c.id)
                OR EXISTS (SELECT 1 FROM product_categories k WHERE k.parent_id = c.id)
                OR EXISTS (SELECT 1 FROM coupon_category_constraints q WHERE q.category_id = c.id AND q.mode = 'include'))`,
            [bigints(left)],
        );
        const empty = left.filter((id) => !used.has(id));
        if (empty.length === 0) break;
        await trx.from("product_categories").whereIn("id", bigints(empty)).delete();
        deleted.push(...empty);
        left = left.filter((id) => used.has(id));
    }
    return { deleted, kept: edited.length + left.length };
}

/** What keeps a sample brand, tag, attribute or collection: something of the shop's own still uses it. */
const GROUPING_USES = {
    collection: "EXISTS (SELECT 1 FROM collection_products l WHERE l.collection_id = e.id)",
    brand: `EXISTS (SELECT 1 FROM product_brand_links l WHERE l.brand_id = e.id)
        OR EXISTS (SELECT 1 FROM coupon_brand_constraints q WHERE q.brand_id = e.id AND q.mode = 'include')`,
    tag: "EXISTS (SELECT 1 FROM product_tag_links l WHERE l.tag_id = e.id)",
    attribute: `EXISTS (SELECT 1 FROM product_attribute_links l WHERE l.attribute_id = e.id)
        OR EXISTS (SELECT 1 FROM product_variation_attributes v WHERE v.attribute_id = e.id)`,
} satisfies Partial<Record<EditableSampleKind, string>>;

/** Hard-deletes the sample collections, brands, tags and attributes nobody edited or uses. Call after the products went. */
export async function deleteSampleGroupings(): Promise<void> {
    const trx = currentTrx();
    for (const [kind, uses] of Object.entries(GROUPING_USES) as Array<[keyof typeof GROUPING_USES, string]>) {
        await lockSamples(kind);
        const { untouched } = await untouchedSampleIds(kind);
        const table = ENTITY_TABLES[kind];
        const used = await pluckIds(trx, `SELECT e.id FROM ${table} e WHERE e.id = ANY(?::bigint[]) AND (${uses})`, [
            bigints(untouched),
        ]);
        const doomed = untouched.filter((id) => !used.has(id));
        if (doomed.length > 0) await trx.from(table).whereIn("id", bigints(doomed)).delete();
    }
}

/**
 * Deletes the made-up reviews, of `productIds` or of the whole shop. They leave a product as soon as it is
 * the merchant's own: no real shop shows a review nobody wrote.
 */
export async function deleteSampleReviews(productIds?: readonly number[]): Promise<void> {
    const query = currentTrx()
        .from("product_reviews")
        .where("tenant_id", String(currentTenantId()))
        .where("reviewer_email", SAMPLE_REVIEWER_EMAIL);
    if (productIds) query.whereIn("product_id", bigints(productIds));
    await query.delete();
}

/** Deletes the media rows of sample photos nothing uses any more. */
export async function deleteSampleMedia(): Promise<void> {
    const trx = currentTrx();
    const markers = (await trx
        .from("sample_records")
        .where("tenant_id", String(currentTenantId()))
        .where("entity_kind", "media")
        .select("entity_id")) as Array<{
        entity_id: string | number;
    }>;
    const ids = markers.map((marker) => Number(marker.entity_id));
    const usage = await mediaUsageCounts(ids);
    const unused = ids.filter((id) => !usage.get(id));
    if (unused.length > 0) await trx.from("media").whereIn("id", bigints(unused)).delete();
}
