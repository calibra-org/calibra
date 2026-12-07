import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { assertShopperTextsSafe, translationTexts } from "#services/ai/dlp";
import { currentMcpRequest } from "#services/ai/mcp_request_store";
import { slugify } from "#services/slug_service";
import { withTenantTransaction } from "#services/tenant_context";

export interface TranslationInput {
    locale: string;
    name: string;
    slug?: string | null;
    description?: string | null;
    short_description?: string | null;
    purchase_note?: string | null;
    external_button_text?: string | null;
    key_features?: string[] | null;
    warranty?: string | null;
}

export type TranslationField =
    | "name"
    | "slug"
    | "description"
    | "short_description"
    | "purchase_note"
    | "external_button_text"
    | "key_features"
    | "warranty";

/**
 * DLP for a grant request's translation write (`docs/mcp.md` §4.9.5): every shopper-visible field
 * (all but the slug) that changes against the stored row of its locale. Covers product, taxonomy,
 * attribute, term and shipping-class text in one place.
 */
async function assertTranslationsSafe(
    trx: TransactionClientContract,
    table: string,
    parentColumn: string,
    parentId: bigint | number,
    rows: TranslationInput[],
    fields: TranslationField[],
): Promise<void> {
    const stored = (await trx
        .from(table)
        .where(parentColumn, String(parentId))
        .whereIn(
            "locale",
            rows.map((row) => row.locale),
        )
        .select("*")) as Array<Record<string, unknown>>;
    const byLocale = new Map(stored.map((row) => [String(row.locale), row]));
    const visible = fields.filter((field) => field !== "slug");
    await assertShopperTextsSafe(translationTexts(rows as unknown as Array<Record<string, unknown>>, visible, byLocale));
}

/**
 * Write/replace translation rows for a translatable parent. `parentColumn` is the FK column on the
 * translation table (e.g. `product_id`). Deletes nothing — `updateOrInsert` upserts based on
 * `(parentColumn, locale)`. Caller passes the active transaction. A grant request's text passes DLP
 * first.
 */
export async function upsertTranslations(
    trx: TransactionClientContract,
    table: string,
    parentColumn: string,
    parentId: bigint | number,
    rows: TranslationInput[],
    fields: TranslationField[],
): Promise<void> {
    if (rows.length === 0) return;
    if (currentMcpRequest()) await assertTranslationsSafe(trx, table, parentColumn, parentId, rows, fields);
    const now = DateTime.utc().toSQL();
    const records = rows.map((row) => {
        const record: Record<string, unknown> = {
            [parentColumn]: parentId,
            locale: row.locale,
            created_at: now,
            updated_at: now,
        };
        for (const field of fields) {
            if (field === "name") {
                record.name = row.name;
            } else if (field === "slug") {
                const baseSlug = row.slug ?? slugify(row.name, row.locale === "fa" ? "fa" : "en");
                record.slug = baseSlug;
            } else if (field === "description") {
                record.description = row.description ?? null;
            } else if (field === "short_description") {
                record.short_description = row.short_description ?? null;
            } else if (field === "purchase_note") {
                record.purchase_note = row.purchase_note ?? null;
            } else if (field === "external_button_text") {
                record.external_button_text = row.external_button_text ?? null;
            } else if (field === "key_features") {
                const features = (row.key_features ?? []).map((f) => f.trim()).filter(Boolean);
                record.key_features = features.length > 0 ? JSON.stringify(features) : null;
            } else if (field === "warranty") {
                record.warranty = row.warranty ?? null;
            }
        }
        return record;
    });

    const mergeColumns = fields.filter((f) => f !== "slug" || true).concat(["updated_at" as never]) as string[];

    await trx.table(table).insert(records).onConflict([parentColumn, "locale"]).merge(mergeColumns);
}

/** Drop and reinsert link rows for a many-to-many pivot. No-ops when ids is undefined. */
export async function syncLinks(
    trx: TransactionClientContract,
    table: string,
    parentColumn: string,
    parentId: bigint | number,
    childColumn: string,
    ids: number[] | undefined,
): Promise<void> {
    if (ids === undefined) return;
    await trx.from(table).where(parentColumn, String(parentId)).delete();
    if (ids.length === 0) return;
    const now = DateTime.utc().toSQL();
    await trx.table(table).insert(
        ids.map((id) => ({
            [parentColumn]: parentId,
            [childColumn]: id,
            created_at: now,
            updated_at: now,
        })),
    );
}

/**
 * Drop and reinsert position-aware many-to-many rows (upsells / cross-sells / grouped members).
 * Order in the `ids` array becomes the `position` value, so the storefront list/card grid renders
 * in the operator's chosen sequence. No-ops when `ids` is undefined.
 */
export async function syncOrderedLinks(
    trx: TransactionClientContract,
    table: string,
    parentColumn: string,
    parentId: bigint | number,
    childColumn: string,
    ids: number[] | undefined,
): Promise<void> {
    if (ids === undefined) return;
    await trx.from(table).where(parentColumn, String(parentId)).delete();
    if (ids.length === 0) return;
    const now = DateTime.utc().toSQL();
    await trx.table(table).insert(
        ids.map((id, position) => ({
            [parentColumn]: parentId,
            [childColumn]: id,
            position,
            created_at: now,
            updated_at: now,
        })),
    );
}

export interface DownloadInput {
    id?: number;
    media_id: number;
    file_label: string;
    download_limit?: number | null;
    download_expiry_days?: number | null;
    position?: number;
}

/**
 * Replace `product_downloads` rows for a product. Replace-all semantics: any row whose id is not
 * in the inbound list is deleted; rows with no id are inserted; rows with an id are updated
 * in-place. Position falls back to the array index when not provided.
 */
export async function syncProductDownloads(
    trx: TransactionClientContract,
    productId: bigint | number,
    downloads: DownloadInput[] | undefined,
): Promise<void> {
    if (downloads === undefined) return;
    const now = DateTime.utc().toSQL();
    const keepIds = downloads.map((d) => d.id).filter((id): id is number => typeof id === "number" && Number.isFinite(id));
    if (keepIds.length === 0) {
        await trx.from("product_downloads").where("product_id", String(productId)).delete();
    } else {
        await trx.from("product_downloads").where("product_id", String(productId)).whereNotIn("id", keepIds).delete();
    }
    let index = 0;
    for (const row of downloads) {
        const position = row.position ?? index;
        if (typeof row.id === "number" && Number.isFinite(row.id)) {
            await trx
                .from("product_downloads")
                .where("id", row.id)
                .where("product_id", String(productId))
                .update({
                    media_id: row.media_id,
                    file_label: row.file_label,
                    download_limit: row.download_limit ?? null,
                    download_expiry_days: row.download_expiry_days ?? null,
                    position,
                    updated_at: now,
                });
        } else {
            await trx.table("product_downloads").insert({
                product_id: productId,
                media_id: row.media_id,
                file_label: row.file_label,
                download_limit: row.download_limit ?? null,
                download_expiry_days: row.download_expiry_days ?? null,
                position,
                created_at: now,
                updated_at: now,
            });
        }
        index += 1;
    }
}

export interface AttributeLinkInput {
    attribute_id: number;
    position?: number;
    visible?: boolean;
    used_for_variation?: boolean;
    /**
     * Customer-facing display type for the choice. Defaults to `dropdown` so unmigrated payloads
     * keep working. The four enum values match the DB CHECK and the OpenAPI schema.
     */
    display_type?: "dropdown" | "pills" | "color_swatch" | "image_swatch";
    term_ids: number[];
}

/**
 * Replace-all sync for the `product_attribute_links` table + its `product_attribute_link_terms`
 * children. Inbound `term_ids` must already belong to the linked attribute — the caller is
 * responsible for that check (validator-side). Order in the array becomes `position`. No-ops
 * when `links` is undefined.
 */
export async function syncProductAttributeLinks(
    trx: TransactionClientContract,
    productId: bigint | number,
    links: AttributeLinkInput[] | undefined,
): Promise<void> {
    if (links === undefined) return;
    /**
     * Dedupe by `attribute_id` before insert so the unique `(product_id, attribute_id)`
     * constraint can't surface as a 500. Last-write-wins on metadata; term_ids unioned across
     * dupes so values the operator picked under either entry survive the merge. The admin
     * already collapses dupes in `formValuesToPayload`, but other clients (or a third-party
     * integration POSTing directly) shouldn't be able to crash the save either.
     */
    const dedupedMap = new Map<number, AttributeLinkInput>();
    for (const link of links) {
        const prior = dedupedMap.get(link.attribute_id);
        if (prior === undefined) {
            dedupedMap.set(link.attribute_id, { ...link, term_ids: [...link.term_ids] });
            continue;
        }
        const merged: number[] = [];
        const seen = new Set<number>();
        for (const id of [...prior.term_ids, ...link.term_ids]) {
            if (seen.has(id)) continue;
            seen.add(id);
            merged.push(id);
        }
        dedupedMap.set(link.attribute_id, { ...link, term_ids: merged });
    }
    const deduped = Array.from(dedupedMap.values());
    const now = DateTime.utc().toSQL();
    await trx
        .from("product_attribute_link_terms")
        .whereIn("link_id", trx.from("product_attribute_links").where("product_id", String(productId)).select("id"))
        .delete();
    await trx.from("product_attribute_links").where("product_id", String(productId)).delete();
    if (deduped.length === 0) return;
    for (let i = 0; i < deduped.length; i += 1) {
        const link = deduped[i]!;
        const [{ id }] = await trx
            .table("product_attribute_links")
            .returning("id")
            .insert({
                product_id: productId,
                attribute_id: link.attribute_id,
                position: link.position ?? i,
                visible: link.visible ?? true,
                used_for_variation: link.used_for_variation ?? false,
                display_type: link.display_type ?? "dropdown",
                created_at: now,
                updated_at: now,
            });
        if (link.term_ids.length > 0) {
            await trx.table("product_attribute_link_terms").insert(
                link.term_ids.map((termId, termPos) => ({
                    link_id: id,
                    term_id: termId,
                    position: termPos,
                    created_at: now,
                    updated_at: now,
                })),
            );
        }
    }
}

export interface CustomAttributeInput {
    id?: number;
    name: string;
    values: string[];
    position?: number;
    visible?: boolean;
    /** Specification group ("Display", "Battery", …); `undefined` keeps the stored group on update. */
    group_name?: string | null;
}

/**
 * Replace `product_custom_attributes` rows for a product. Same diff-by-id shape as
 * {@link syncProductDownloads}: rows whose `id` is not in the inbound list are deleted,
 * rows with no id are inserted, rows with an id are updated in-place. Position falls back
 * to array index. Values are stored as a JSONB string[] inline — they have no shared term
 * table by design, and they never feed the variations cartesian builder.
 */
export async function syncProductCustomAttributes(
    trx: TransactionClientContract,
    productId: bigint | number,
    rows: CustomAttributeInput[] | undefined,
): Promise<void> {
    if (rows === undefined) return;
    const now = DateTime.utc().toSQL();
    const keepIds = rows.map((r) => r.id).filter((id): id is number => typeof id === "number" && Number.isFinite(id));
    if (keepIds.length === 0) {
        await trx.from("product_custom_attributes").where("product_id", String(productId)).delete();
    } else {
        await trx.from("product_custom_attributes").where("product_id", String(productId)).whereNotIn("id", keepIds).delete();
    }
    let index = 0;
    for (const row of rows) {
        const position = row.position ?? index;
        const valuesJson = JSON.stringify(row.values ?? []);
        if (typeof row.id === "number" && Number.isFinite(row.id)) {
            await trx
                .from("product_custom_attributes")
                .where("id", row.id)
                .where("product_id", String(productId))
                .update({
                    name: row.name,
                    values: valuesJson,
                    position,
                    visible: row.visible ?? true,
                    ...(row.group_name !== undefined ? { group_name: row.group_name?.trim() || null } : {}),
                    updated_at: now,
                });
        } else {
            await trx.table("product_custom_attributes").insert({
                product_id: productId,
                name: row.name,
                values: valuesJson,
                position,
                visible: row.visible ?? true,
                group_name: row.group_name?.trim() || null,
                created_at: now,
                updated_at: now,
            });
        }
        index += 1;
    }
}

/** Replace `product_images` rows for a product with the given media ids, preserving order. */
export async function syncProductImages(
    trx: TransactionClientContract,
    productId: bigint | number,
    mediaIds: number[] | undefined,
): Promise<void> {
    if (mediaIds === undefined) return;
    await trx.from("product_images").where("product_id", String(productId)).delete();
    if (mediaIds.length === 0) return;
    const now = DateTime.utc().toSQL();
    await trx.table("product_images").insert(
        mediaIds.map((mediaId, position) => ({
            product_id: productId,
            media_id: mediaId,
            position,
            created_at: now,
            updated_at: now,
        })),
    );
}

/** A pragmatic catch-all transaction helper so controllers don't repeat `withTenantTransaction(async (trx) => { ... })`. */
export function withTransaction<T>(fn: (trx: TransactionClientContract) => Promise<T>): Promise<T> {
    return withTenantTransaction(fn);
}
