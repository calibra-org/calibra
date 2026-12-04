import { BusinessRuleException } from "#exceptions/domain_exceptions";
import { bustAfterCommit } from "#services/cache_invalidation";
import { CacheTags } from "#services/cache_keys";
import { loadProductPicks } from "#services/recs/related";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The merchant's recommendation controls (`docs/recommendations.md` §6.10, P1.7), all on the
 * request transaction under the shop's RLS context with an explicit tenant predicate (§6.11):
 *
 * - **Exclusions** (`rec_settings`): products, categories (with everything under them) and brands
 *   that no recommendation widget shows. Manual only: there is no automatic sensitive-category
 *   list (owner decision D-Q4).
 * - **Automatic suggestions per product** (`rec_settings.automatic_off_product_ids`): off means the
 *   product's own lists show only the merchant's picks (upsells and cross-sells, set in the product
 *   editor), as Shopify's "also show automatic suggestions" switch.
 * - **Card headlines** (`rec_category_settings.headline`): a category's "picks for you" card title,
 *   per language.
 * - **Price bands** (`rec_category_settings.price_band_threshold` / `price_band_enabled`, Phase 2): the
 *   "{category} under {price}" card's threshold (Rial minor units; empty = the category's median price,
 *   rounded up) and its per-category switch.
 *
 * Every write is settle-then-persist on the backend: a same-value write changes nothing and busts
 * nothing (`changed: false`). Exclusion changes bust the shop's coarse `recs:all` tag, so every
 * cached product page drops an excluded item at once; the nightly build drops it from the stored
 * lists too (exclusions are part of its input hash).
 */

export interface RecsMerchantSettings {
    excluded_product_ids: number[];
    excluded_category_ids: number[];
    excluded_brand_ids: number[];
    updated_at: string | null;
}

export type ExclusionPatch = Partial<
    Pick<RecsMerchantSettings, "excluded_product_ids" | "excluded_category_ids" | "excluded_brand_ids">
>;

/** At most this many ids per exclusion list (a guard, far above any real shop's need). */
export const MAX_EXCLUSIONS = 500;

const tenantParam = () => String(currentTenantId());
const ids = (values: Array<string | number> | null | undefined) => (values ?? []).map(Number);
const iso = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString() : null);

interface SettingsRow {
    excluded_product_ids: Array<string | number> | null;
    excluded_category_ids: Array<string | number> | null;
    excluded_brand_ids: Array<string | number> | null;
    automatic_off_product_ids: Array<string | number> | null;
    updated_at: Date | string | null;
}

async function readRow(): Promise<SettingsRow | null> {
    const result = await currentTrx().rawQuery<{ rows: SettingsRow[] }>(
        `SELECT excluded_product_ids, excluded_category_ids, excluded_brand_ids, automatic_off_product_ids, updated_at
           FROM rec_settings WHERE tenant_id = ?`,
        [tenantParam()],
    );
    return result.rows[0] ?? null;
}

function toSettings(row: SettingsRow | null): RecsMerchantSettings {
    return {
        excluded_product_ids: ids(row?.excluded_product_ids),
        excluded_category_ids: ids(row?.excluded_category_ids),
        excluded_brand_ids: ids(row?.excluded_brand_ids),
        updated_at: iso(row?.updated_at),
    };
}

/** The shop's exclusions (empty lists before the first write). */
export async function readMerchantSettings(): Promise<RecsMerchantSettings> {
    return toSettings(await readRow());
}

/** Distinct ids in first-seen order. */
function unique(values: ReadonlyArray<number>): number[] {
    return [...new Set(values)];
}

const sameSet = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) => {
    if (a.length !== b.length) return false;
    const set = new Set(a);
    return b.every((value) => set.has(value));
};

/** The ids of `table` that belong to this shop (products: not deleted). */
async function ownIds(table: "products" | "product_categories" | "product_brands", values: number[]): Promise<Set<number>> {
    if (values.length === 0) return new Set();
    const deleted = table === "products" ? "AND deleted_at IS NULL" : "";
    const result = await currentTrx().rawQuery<{ rows: Array<{ id: string | number }> }>(
        `SELECT id FROM ${table} WHERE tenant_id = ? AND id = ANY(?::bigint[]) ${deleted}`,
        [tenantParam(), values],
    );
    return new Set(result.rows.map((row) => Number(row.id)));
}

/** Refuses ids that are not this shop's (another shop's product, a deleted one, a typo) with a 422. */
async function assertOwn(
    field: string,
    table: "products" | "product_categories" | "product_brands",
    values: number[],
): Promise<void> {
    const own = await ownIds(table, values);
    const unknown = values.filter((value) => !own.has(value));
    if (unknown.length > 0) {
        throw new BusinessRuleException("Unknown ids in the exclusions", "recs_unknown_ids", { field, ids: unknown });
    }
}

/** The exclusion lists, as written; unchanged lists write nothing. */
export async function updateMerchantSettings(
    patch: ExclusionPatch,
): Promise<{ settings: RecsMerchantSettings; changed: boolean }> {
    const current = toSettings(await readRow());
    const next = {
        excluded_product_ids: unique(patch.excluded_product_ids ?? current.excluded_product_ids),
        excluded_category_ids: unique(patch.excluded_category_ids ?? current.excluded_category_ids),
        excluded_brand_ids: unique(patch.excluded_brand_ids ?? current.excluded_brand_ids),
    };
    const changed =
        !sameSet(next.excluded_product_ids, current.excluded_product_ids) ||
        !sameSet(next.excluded_category_ids, current.excluded_category_ids) ||
        !sameSet(next.excluded_brand_ids, current.excluded_brand_ids);
    if (!changed) return { settings: current, changed: false };

    /** Only newly added ids are checked: a product deleted since it was excluded never blocks a save. */
    const added = (list: number[], before: number[]) => list.filter((id) => !before.includes(id));
    await assertOwn("excluded_product_ids", "products", added(next.excluded_product_ids, current.excluded_product_ids));
    await assertOwn(
        "excluded_category_ids",
        "product_categories",
        added(next.excluded_category_ids, current.excluded_category_ids),
    );
    await assertOwn("excluded_brand_ids", "product_brands", added(next.excluded_brand_ids, current.excluded_brand_ids));

    const trx = currentTrx();
    await trx.rawQuery(
        `INSERT INTO rec_settings (tenant_id, excluded_product_ids, excluded_category_ids, excluded_brand_ids, updated_at)
         VALUES (?, ?::bigint[], ?::bigint[], ?::bigint[], now())
         ON CONFLICT (tenant_id) DO UPDATE SET
            excluded_product_ids = EXCLUDED.excluded_product_ids,
            excluded_category_ids = EXCLUDED.excluded_category_ids,
            excluded_brand_ids = EXCLUDED.excluded_brand_ids,
            updated_at = now()`,
        [tenantParam(), next.excluded_product_ids, next.excluded_category_ids, next.excluded_brand_ids],
    );
    await bustAfterCommit([CacheTags.recsAll(currentTenantId())], trx);
    return { settings: toSettings(await readRow()), changed: true };
}

export interface ProductRecSettings {
    product_id: number;
    /** Automatic suggestions shown beside the merchant's picks (default on). */
    automatic: boolean;
    /** "Similar picks" (upsells), in their order. */
    similar_pick_ids: number[];
    /** "Goes with" picks (cross-sells), in their order. */
    goes_with_pick_ids: number[];
}

/** Whether `productId` is a live product of this shop. */
async function productExists(productId: number): Promise<boolean> {
    return (await ownIds("products", [productId])).has(productId);
}

/** One product's recommendation settings, or `null` when it is not this shop's. */
export async function readProductRecSettings(productId: number): Promise<ProductRecSettings | null> {
    if (!(await productExists(productId))) return null;
    const row = await readRow();
    const picks = await loadProductPicks(productId);
    return {
        product_id: productId,
        automatic: !ids(row?.automatic_off_product_ids).includes(productId),
        similar_pick_ids: picks.similar,
        goes_with_pick_ids: picks.goesWith,
    };
}

/** Switch a product's automatic suggestions; a same-value write changes nothing. `null` when not this shop's. */
export async function setProductAutomatic(
    productId: number,
    automatic: boolean,
): Promise<{ settings: ProductRecSettings; changed: boolean } | null> {
    const before = await readProductRecSettings(productId);
    if (!before) return null;
    if (before.automatic === automatic) return { settings: before, changed: false };
    const trx = currentTrx();
    await trx.rawQuery(
        automatic
            ? `UPDATE rec_settings SET automatic_off_product_ids = array_remove(automatic_off_product_ids, ?::bigint), updated_at = now()
                WHERE tenant_id = ?`
            : `INSERT INTO rec_settings (tenant_id, automatic_off_product_ids, updated_at) VALUES (?, ARRAY[?::bigint], now())
               ON CONFLICT (tenant_id) DO UPDATE SET
                  automatic_off_product_ids = array_append(array_remove(rec_settings.automatic_off_product_ids, ?::bigint), ?::bigint),
                  updated_at = now()`,
        automatic ? [productId, tenantParam()] : [tenantParam(), productId, productId, productId],
    );
    await bustAfterCommit([CacheTags.recsProduct(currentTenantId(), productId)], trx);
    return { settings: { ...before, automatic }, changed: true };
}

/** A card headline per language (`fa`, `en`); a missing language falls back to the default title. */
export type Headline = Partial<Record<"fa" | "en", string>>;

/** The "{category} under {price}" card's settings (W7). */
export interface CategoryPriceBand {
    /** Rial minor units, or `null` (the category's median price, rounded up). */
    threshold: number | null;
    /** The card may appear for this category (default on). */
    enabled: boolean;
}

export interface CategoryCardSettings {
    category_id: number;
    headline: Headline;
    price_band: CategoryPriceBand;
    updated_at: string | null;
}

const DEFAULT_PRICE_BAND: CategoryPriceBand = { threshold: null, enabled: true };

interface CategoryRow {
    category_id?: string | number;
    headline: unknown;
    price_band_threshold: string | number | null;
    price_band_enabled: boolean | null;
    updated_at: Date | string | null;
}

const priceBandOf = (row: CategoryRow | undefined): CategoryPriceBand =>
    row
        ? {
              threshold: row.price_band_threshold === null ? null : Number(row.price_band_threshold),
              enabled: row.price_band_enabled !== false,
          }
        : { ...DEFAULT_PRICE_BAND };

/** A row that holds nothing but defaults is deleted rather than kept. */
const isDefault = (headline: Headline, band: CategoryPriceBand) =>
    Object.keys(headline).length === 0 && band.threshold === null && band.enabled;

/**
 * Phrases that promise a personal price or exclusivity (PR-10, §8.2). A headline sits on a personal
 * card, where it would read as a price made for this shopper, so the same list the storefront's copy
 * test enforces on its own strings is refused here. Matched after folding Arabic letters, ZWNJ and case.
 */
const PERSONAL_PRICE_PHRASES = ["مخصوص شما", "ویژه شما", "فقط برای شما", "exclusive", "just for you", "only for you"];

const foldHeadline = (text: string) =>
    text
        .toLowerCase()
        .replaceAll("ي", "ی")
        .replaceAll("ك", "ک")
        .replaceAll("ۀ", "ه")
        .replaceAll("هٔ", "ه")
        .replaceAll("\u200c", " ")
        .replace(/\s+/g, " ");

/** Whether a headline promises a personal price (see {@link PERSONAL_PRICE_PHRASES}). */
export function promisesPersonalPrice(text: string): boolean {
    const folded = foldHeadline(text);
    return PERSONAL_PRICE_PHRASES.some((phrase) => folded.includes(phrase));
}

/** The longest headline (a card title, one line on a phone). */
export const MAX_HEADLINE = 60;

function cleanHeadline(value: unknown): Headline {
    const out: Headline = {};
    if (!value || typeof value !== "object") return out;
    for (const locale of ["fa", "en"] as const) {
        const text = (value as Record<string, unknown>)[locale];
        if (typeof text === "string" && text.trim() !== "") out[locale] = text.trim();
    }
    return out;
}

/** Every category with a card setting (a headline, a price-band threshold, or the price band switched off). */
export async function listCategoryCardSettings(): Promise<CategoryCardSettings[]> {
    const result = await currentTrx().rawQuery<{ rows: CategoryRow[] }>(
        `SELECT s.category_id, s.headline, s.price_band_threshold, s.price_band_enabled, s.updated_at
           FROM rec_category_settings s
           JOIN product_categories c ON c.id = s.category_id AND c.tenant_id = s.tenant_id
          WHERE s.tenant_id = ? ORDER BY s.category_id`,
        [tenantParam()],
    );
    return result.rows.map((row) => ({
        category_id: Number(row.category_id),
        headline: cleanHeadline(row.headline),
        price_band: priceBandOf(row),
        updated_at: iso(row.updated_at),
    }));
}

/** One category's card settings (defaults before the first write); `null` when not this shop's. */
export async function readCategoryCardSettings(categoryId: number): Promise<CategoryCardSettings | null> {
    if (!(await ownIds("product_categories", [categoryId])).has(categoryId)) return null;
    const result = await currentTrx().rawQuery<{ rows: CategoryRow[] }>(
        `SELECT headline, price_band_threshold, price_band_enabled, updated_at
           FROM rec_category_settings WHERE tenant_id = ? AND category_id = ?`,
        [tenantParam(), categoryId],
    );
    const row = result.rows[0];
    return {
        category_id: categoryId,
        headline: cleanHeadline(row?.headline),
        price_band: priceBandOf(row),
        updated_at: iso(row?.updated_at),
    };
}

/** The highest accepted price-band threshold (Rial minor units; far above any real price). */
export const MAX_PRICE_BAND_THRESHOLD = 1_000_000_000_000_000;

export interface CategoryCardPatch {
    /** Per language: a string sets it, `null` / `""` clears it, an absent language keeps what is stored. */
    headline?: Partial<Record<"fa" | "en", string | null>>;
    /** Rial minor units; `null` clears it (the median). Absent keeps it. */
    priceBandThreshold?: number | null;
    priceBandEnabled?: boolean;
}

/**
 * Write a category's card settings: the headline for the languages given (the admin edits one
 * language at a time) and the price band. A row left with only defaults is removed. Same values →
 * nothing written (`changed: false`). `null` when the category is not this shop's.
 */
export async function setCategoryCardSettings(
    categoryId: number,
    patch: CategoryCardPatch,
): Promise<{ settings: CategoryCardSettings; changed: boolean } | null> {
    const before = await readCategoryCardSettings(categoryId);
    if (!before) return null;
    const next: Headline = { ...before.headline };
    for (const locale of ["fa", "en"] as const) {
        if (!patch.headline || !(locale in patch.headline)) continue;
        const text = patch.headline[locale]?.trim() ?? "";
        if (text === "") delete next[locale];
        else next[locale] = text;
    }
    const band: CategoryPriceBand = {
        threshold: patch.priceBandThreshold === undefined ? before.price_band.threshold : patch.priceBandThreshold,
        enabled: patch.priceBandEnabled ?? before.price_band.enabled,
    };
    const headlineChanged = next.fa !== before.headline.fa || next.en !== before.headline.en;
    const bandChanged = band.threshold !== before.price_band.threshold || band.enabled !== before.price_band.enabled;
    if (!headlineChanged && !bandChanged) return { settings: before, changed: false };
    if (headlineChanged) {
        for (const text of Object.values(next)) {
            if (promisesPersonalPrice(text)) {
                throw new BusinessRuleException(
                    "A card headline may not promise a personal price",
                    "recs_headline_personal_price",
                );
            }
        }
    }
    const trx = currentTrx();
    if (isDefault(next, band)) {
        await trx.rawQuery("DELETE FROM rec_category_settings WHERE tenant_id = ? AND category_id = ?", [
            tenantParam(),
            categoryId,
        ]);
        return {
            settings: { category_id: categoryId, headline: {}, price_band: { ...DEFAULT_PRICE_BAND }, updated_at: null },
            changed: true,
        };
    }
    await trx.rawQuery(
        `INSERT INTO rec_category_settings (tenant_id, category_id, headline, price_band_threshold, price_band_enabled, updated_at)
         VALUES (?, ?, ?::jsonb, ?, ?, now())
         ON CONFLICT (tenant_id, category_id) DO UPDATE SET
            headline = EXCLUDED.headline, price_band_threshold = EXCLUDED.price_band_threshold,
            price_band_enabled = EXCLUDED.price_band_enabled, updated_at = now()`,
        [tenantParam(), categoryId, JSON.stringify(next), band.threshold, band.enabled] as never,
    );
    return { settings: (await readCategoryCardSettings(categoryId))!, changed: true };
}

/** The price-band settings of `categoryIds` (defaults for categories without a row). */
export async function loadPriceBandSettings(categoryIds: ReadonlyArray<number>): Promise<Map<number, CategoryPriceBand>> {
    const out = new Map<number, CategoryPriceBand>();
    const unique = [...new Set(categoryIds)];
    if (unique.length === 0) return out;
    const result = await currentTrx().rawQuery<{ rows: CategoryRow[] }>(
        `SELECT category_id, headline, price_band_threshold, price_band_enabled, updated_at
           FROM rec_category_settings WHERE tenant_id = ? AND category_id = ANY(?::bigint[])`,
        [tenantParam(), unique],
    );
    for (const row of result.rows) out.set(Number(row.category_id), priceBandOf(row));
    return out;
}

/**
 * The card headlines of `categoryIds` in `locale` (falling back to Persian, the shops' main
 * language), for the personal offer cards. Categories without one are missing from the map.
 */
export async function loadCardHeadlines(categoryIds: ReadonlyArray<number>, locale: string): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    const unique = [...new Set(categoryIds)];
    if (unique.length === 0) return out;
    const result = await currentTrx().rawQuery<{ rows: Array<{ category_id: string | number; headline: unknown }> }>(
        "SELECT category_id, headline FROM rec_category_settings WHERE tenant_id = ? AND category_id = ANY(?::bigint[])",
        [tenantParam(), unique],
    );
    for (const row of result.rows) {
        const headline = cleanHeadline(row.headline);
        const text = (locale === "en" ? headline.en : headline.fa) ?? headline.fa ?? headline.en;
        if (text) out.set(Number(row.category_id), text);
    }
    return out;
}
