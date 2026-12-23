import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";

import { SampleDataService, type SampleOutcome, sampleStamp } from "#services/samples/sample_data_service";
import type { SampleRecordKind, ShopKind } from "#services/samples/sample_kinds";
import { forgetPublishedSamplePhotos } from "#services/samples/sample_media";
import { resetPhase05 } from "#tests/helpers/orders";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Every table the sample seeder writes to, with the rows of the test shop. */
export const SAMPLE_TABLES = [
    "sample_records",
    "products",
    "product_translations",
    "product_images",
    "inventory_items",
    "inventory_movements",
    "product_categories",
    "product_category_translations",
    "product_category_links",
    "product_brands",
    "product_brand_translations",
    "product_brand_links",
    "product_cross_sells",
    "product_variations",
    "product_reviews",
    "collections",
    "collection_translations",
    "collection_products",
    "deals",
    "media",
    "customers",
    "customer_addresses",
    "orders",
    "order_line_items",
    "order_addresses",
    "order_shipping_lines",
    "order_status_history",
] as const;

/** The number of test-shop rows in each of {@link SAMPLE_TABLES}. */
export async function sampleTableCounts(): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const table of SAMPLE_TABLES) {
        const row = await db.from(table).where("tenant_id", TEST_TENANT_ID).count("* as n").first();
        counts[table] = Number(row?.n ?? 0);
    }
    return counts;
}

/** The shared sample photos in the bucket (Drive's fake disk). */
export async function sharedPhotoFiles(): Promise<string[]> {
    try {
        const { objects } = await drive.use("media").listAll("samples/", { recursive: true });
        return [...objects].filter((entry) => entry.isFile).map((entry) => (entry as { key: string }).key);
    } catch {
        return [];
    }
}

/** The files under the test shop's media prefix (Drive's fake disk). */
export async function shopMediaFiles(): Promise<string[]> {
    const disk = drive.use("media");
    try {
        const { objects } = await disk.listAll(`tenants/${TEST_TENANT_ID}/`, { recursive: true });
        return [...objects].filter((entry) => entry.isFile).map((entry) => (entry as { key: string }).key);
    } catch {
        return [];
    }
}

/** A shop with no catalog, customers, orders, photos or sample state. */
export async function resetSamples(): Promise<void> {
    forgetPublishedSamplePhotos();
    await drive
        .use("media")
        .deleteAll("samples/")
        .catch(() => undefined);
    await resetPhase05();
    await db.from("sample_records").delete();
    await db.from("storefront_designs").where("tenant_id", TEST_TENANT_ID).delete();
    for (const table of ["collections", "product_brands", "product_categories"])
        await db.from(table).where("tenant_id", TEST_TENANT_ID).delete();
    await db.from("media").where("tenant_id", TEST_TENANT_ID).delete();
    await db.from("tenants").where("id", TEST_TENANT_ID).update({ attributes: "{}" });
    await drive
        .use("media")
        .deleteAll(`tenants/${TEST_TENANT_ID}/`)
        .catch(() => undefined);
}

/** Stamps the test shop the way a creation does, without seeding. */
export async function stampSamples(kind: ShopKind | null = "fashion"): Promise<void> {
    const stamp = await sampleStamp({ shopKind: kind, withSamples: true });
    await db
        .from("tenants")
        .where("id", TEST_TENANT_ID)
        .update({ attributes: JSON.stringify({ signup: stamp.signup, ...stamp.samples }) });
}

export async function seedSamples(kind: ShopKind | null = "fashion"): Promise<SampleOutcome> {
    await stampSamples(kind);
    return SampleDataService.ensure(TEST_TENANT_ID);
}

/** The ids marked as `kind`, oldest first. */
export async function markedIds(kind: SampleRecordKind): Promise<number[]> {
    const rows = (await db
        .from("sample_records")
        .where({ tenant_id: TEST_TENANT_ID, entity_kind: kind })
        .orderBy("entity_id")
        .select("entity_id")) as Array<{ entity_id: string | number }>;
    return rows.map((row) => Number(row.entity_id));
}

export async function sampleStatus() {
    return runInTestTenant(() => SampleDataService.status());
}
