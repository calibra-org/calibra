import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { publicUrlForKey } from "#services/media_storage";
import type { ShopKind } from "#services/samples/sample_kinds";
import { markSamples, seedOrders, type SeededBanner, type SeededSamples } from "#services/samples/sample_seeder";
import {
    RULE_REFS,
    type SampleShopSnapshot,
    type SnapshotRow,
    type SnapshotTable,
    snapshotTables,
} from "#services/samples/shop/snapshot";
import { shopFileKey } from "#services/samples/shop/store";
import { currentTenantId } from "#services/tenant_context";

/** How many products the sample orders draw from (`SAMPLE_ORDERS`). */
export const ORDERED_PRODUCTS = 8;

/** Texts no two rows of a shop may share, by table. A shop that already has one keeps it; the sample gets a number. */
const UNIQUE_TEXTS: Partial<Record<SnapshotTable, string>> = {
    product_category_translations: "slug",
    product_brand_translations: "slug",
    product_tag_translations: "slug",
    product_translations: "slug",
    collections: "slug",
    product_attributes: "code",
};

type IdMap = Map<number, number>;

/** One fresh id for every row other rows name, from the tables' own sequences. */
async function allocateIds(
    trx: TransactionClientContract,
    snapshot: SampleShopSnapshot,
): Promise<Partial<Record<SnapshotTable, IdMap>>> {
    const maps: Partial<Record<SnapshotTable, IdMap>> = {};
    for (const [table, spec] of snapshotTables) {
        const rows = snapshot.tables[table] ?? [];
        if (!spec.keyed || rows.length === 0) continue;
        const result = await trx.rawQuery<{ rows: Array<{ id: string }> }>(
            "SELECT nextval(pg_get_serial_sequence(?, 'id')) AS id FROM generate_series(1, ?::int)",
            [table, rows.length],
        );
        maps[table] = new Map(rows.map((row, index) => [Number(row.id), Number(result.rows[index]!.id)]));
    }
    return maps;
}

async function takenTexts(trx: TransactionClientContract, table: SnapshotTable, column: string): Promise<Set<string>> {
    const rows = (await trx
        .from(table)
        .where("tenant_id", String(currentTenantId()))
        .whereNotNull(column)
        .select(`${column} as text`)) as Array<{ text: string }>;
    return new Set(rows.map((row) => row.text.toLowerCase()));
}

function freeText(text: string, taken: Set<string>): string {
    let free = text;
    for (let n = 2; taken.has(free.toLowerCase()); n += 1) free = `${text}-${n}`;
    taken.add(free.toLowerCase());
    return free;
}

/** All rows of a table in one statement; the columns are the ones the snapshot has. */
async function insertRows(trx: TransactionClientContract, table: string, rows: readonly SnapshotRow[]): Promise<void> {
    if (rows.length === 0) return;
    const columns = Object.keys(rows[0]!)
        .map((column) => `"${column}"`)
        .join(", ");
    await trx.rawQuery(
        `INSERT INTO "${table}" (${columns}) SELECT ${columns} FROM jsonb_populate_recordset(NULL::"${table}", ?::jsonb)`,
        [JSON.stringify(rows)],
    );
}

/** The bucket's address of a snapshot's picture and its sizes. */
function mediaAddresses(kind: ShopKind, row: SnapshotRow): SnapshotRow {
    const at = (name: unknown) => publicUrlForKey(shopFileKey(kind, String(name)));
    const { variants } = row.attributes as { variants: Record<string, { url: string }> };
    return {
        url: at(row.url),
        attributes: {
            variants: Object.fromEntries(
                Object.entries(variants).map(([name, variant]) => [name, { ...variant, url: at(variant.url) }]),
            ),
        },
    };
}

/**
 * Copies a whole sample shop into the current one: catalogue, options, brands, collections, offers,
 * reviews and banners, then the sample customers and orders every new shop gets. Everything is marked, so
 * one removal takes it all. Runs on the caller's tenant transaction, in one statement per table.
 */
export async function seedSampleShop(
    trx: TransactionClientContract,
    kind: ShopKind,
    snapshot: SampleShopSnapshot,
    now: Date = new Date(),
): Promise<SeededSamples> {
    const shift = now.getTime() - Date.parse(snapshot.taken_at);
    const ids = await allocateIds(trx, snapshot);
    const idOf = (table: SnapshotTable, id: unknown): number | null =>
        id === null || id === undefined ? null : (ids[table]?.get(Number(id)) ?? null);
    const banners = new Map(snapshot.banners.map((banner) => [banner.media_id, banner]));

    for (const [table, spec] of snapshotTables) {
        const source = snapshot.tables[table] ?? [];
        if (source.length === 0) continue;
        const unique = UNIQUE_TEXTS[table];
        const taken = unique ? await takenTexts(trx, table, unique) : null;
        const skus = table === "products" || table === "product_variations" ? await takenTexts(trx, table, "sku") : null;
        const rows = source.map((original) => {
            const row: SnapshotRow = { ...original };
            if (spec.keyed) row.id = idOf(table, original.id);
            for (const [column, target] of Object.entries(spec.refs ?? {}))
                row[column] = idOf(target as SnapshotTable, row[column]);
            for (const [column, value] of Object.entries(row)) {
                if (column.endsWith("_at") && typeof value === "string")
                    row[column] = new Date(Date.parse(value) + shift).toISOString();
            }
            if (unique && taken) row[unique] = freeText(String(row[unique]), taken);
            if (skus && typeof row.sku === "string" && skus.has(row.sku.toLowerCase())) row.sku = null;
            if (table === "products") row.default_variation_id = null;
            if (table === "collections") {
                const rules = { ...(row.rules as Record<string, unknown>) };
                for (const [key, target] of Object.entries(RULE_REFS)) {
                    if (Array.isArray(rules[key]))
                        rules[key] = rules[key].map((id) => idOf(target, id)).filter((id) => id !== null);
                }
                row.rules = rules;
            }
            if (table === "media") {
                Object.assign(row, mediaAddresses(kind, original));
                const banner = banners.get(Number(original.id));
                if (banner) {
                    const { media_id: _source, ...about } = banner;
                    const seeded: SeededBanner = {
                        ...about,
                        category_id: idOf("product_categories", banner.category_id),
                        phone_id: idOf("media", banner.phone_id),
                    };
                    row.attributes = { ...(row.attributes as object), sample_banner: seeded };
                }
            }
            return row;
        });
        await insertRows(trx, table, rows);
    }

    const products = snapshot.tables.products ?? [];
    const defaults = products
        .filter((row) => row.default_variation_id !== null)
        .map((row) => ({ id: idOf("products", row.id), variation: idOf("product_variations", row.default_variation_id) }));
    await trx.rawQuery(
        `UPDATE products p SET default_variation_id = d.variation
           FROM jsonb_to_recordset(?::jsonb) AS d(id bigint, variation bigint)
          WHERE p.id = d.id AND d.variation IS NOT NULL`,
        [JSON.stringify(defaults)],
    );

    const names = new Map((snapshot.tables.product_translations ?? []).map((row) => [Number(row.product_id), String(row.name)]));
    const ordered = products
        .filter((row) => row.type === "simple" && row.regular_price !== null)
        .slice(0, ORDERED_PRODUCTS)
        .map((row) => ({
            id: idOf("products", row.id)!,
            name: names.get(Number(row.id))!,
            price: Number(row.sale_price ?? row.regular_price),
        }));
    const { customerIds, orderIds } = await seedOrders(trx, ordered, now);

    const all = (table: SnapshotTable) => [...(ids[table]?.values() ?? [])];
    await markSamples(trx, "product", all("products"));
    await markSamples(trx, "category", all("product_categories"));
    await markSamples(trx, "brand", all("product_brands"));
    await markSamples(trx, "tag", all("product_tags"));
    await markSamples(trx, "attribute", all("product_attributes"));
    await markSamples(trx, "collection", all("collections"));
    await markSamples(trx, "customer", customerIds);
    await markSamples(trx, "order", orderIds);
    await markSamples(trx, "media", all("media"));
    return { productIds: all("products"), categoryIds: all("product_categories"), customerIds, orderIds };
}
