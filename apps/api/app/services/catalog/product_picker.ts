import { escapeLike, foldSearchText, SEARCH_DROP, SEARCH_FOLD, searchAlternates } from "@raayti/links";

import { isStockStatus, type StorefrontStockStatus, toStorefrontStockStatus } from "#services/catalog/stock_availability";
import { pickVariantUrl } from "#services/media_variants";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The admin product picker's search (`GET /admin/products/picker`): one ranked, Persian-aware query
 * over everything a merchant types to find a product, with a lean row for the picker list.
 *
 * Matching. The query and every searchable field are folded the same way (`@raayti/links`
 * `SEARCH_FOLD` / `SEARCH_DROP` through SQL `translate()`, the twin of `foldSearchText`): Arabic yeh
 * and kaf, Persian and Arabic digits, ZWNJ, tatweel and diacritics. Every query word must appear in
 * the product's names (fa + en, slugs too), SKU / GTIN, a version's SKU / GTIN, its brands or its
 * categories; the whole query with its spaces removed also matches, so `پلی‌استیشن`, `پلی استیشن`
 * and `playstation5` find what was written with or without the gap. A word also matches in its
 * other script (`searchAlternates`: `آیفون` finds «iPhone 16», `samsung` finds «سامسونگ»).
 *
 * Ranking (lower first): an exact SKU / GTIN (the product's or a version's), a code prefix, a name
 * that starts with the query, a name word that starts with it, every word inside the name, a code
 * that contains it, then brand / category matches. Ties go to published, in-stock, best-selling
 * (last 90 days), shorter names, newer rows.
 *
 * Typos. When nothing matches, each word of four or more letters is retried at edit distance one
 * (a letter missing, extra, wrong or two swapped) as a set of `LIKE` patterns, and the response says
 * `fuzzy: true`. Plain SQL, no extension.
 *
 * With no query it suggests: best-selling first (last 90 days), then recently updated. `ids`
 * describes saved selections in the order given, trashed products included (flagged `deleted`).
 */

export const PICKER_MAX_LIMIT = 50;
export const PICKER_DEFAULT_LIMIT = 20;
export const PICKER_MAX_IDS = 100;
/** The shortest word retried with one typo (shorter ones match far too much at distance one). */
const TYPO_MIN_LENGTH = 4;
const TYPO_MAX_LENGTH = 24;
/** Marks "any one letter" while building a pattern (a NUL never comes from a query). */
const ANY_ONE = "\u0000";

export const PICKER_STATUSES = ["publish", "draft", "pending", "private"] as const;
export const PICKER_TYPES = ["simple", "variable", "grouped", "external"] as const;

export interface PickerQuery {
    q?: string;
    page?: number;
    limit?: number;
    ids?: number[];
    status?: string[];
    type?: string[];
    inStock?: boolean;
    category?: number;
    locale: string;
}

export type PickerMatch = "code" | "variation" | "name" | "other";

export interface PickerProductRow {
    id: number;
    type: string;
    status: string;
    deleted: boolean;
    name: string;
    /** The other language's name when it differs (an English model name under a Persian title). */
    name_secondary: string | null;
    sku: string | null;
    gtin: string | null;
    thumbnail_url: string | null;
    regular_price: number | null;
    sale_price: number | null;
    /** What a shopper pays now (live deal → live sale → regular); a version range for variable products. */
    price: number | null;
    price_max: number | null;
    stock_status: StorefrontStockStatus;
    /** Sum of tracked stock rows; `null` when nothing is tracked. */
    stock_quantity: number | null;
    variation_count: number;
    brand: string | null;
    category: string | null;
    /** Why a search returned it; `null` for suggestions and ids. */
    match: PickerMatch | null;
    /** The version whose SKU / GTIN matched the query. */
    matched_variation: { id: number; sku: string | null } | null;
}

export interface PickerResult {
    data: PickerProductRow[];
    meta: { page: number; limit: number; total: number; lastPage: number; mode: "search" | "suggest" | "ids"; fuzzy: boolean };
}

export interface PickerVariationRow {
    id: number;
    label: string | null;
    sku: string | null;
    gtin: string | null;
    status: string;
    thumbnail_url: string | null;
    regular_price: number | null;
    sale_price: number | null;
    price: number | null;
    stock_status: StorefrontStockStatus;
    stock_quantity: number | null;
}

/** A raw SQL binding. */
type Binding = string | number;

const FOLD_FROM = SEARCH_FOLD.from + SEARCH_DROP;
const FOLD_TO = SEARCH_FOLD.to;

/** `translate(lower(<expr>), from, to)`: the SQL twin of `foldSearchText` (spaces are collapsed by the caller's tokens). */
function fold(expression: string): string {
    return `translate(lower(coalesce(${expression}, '')), '${FOLD_FROM}', '${FOLD_TO}')`;
}

/** The folded words of a query, at most 6, each at most 40 characters. */
export function pickerTokens(query: string): string[] {
    const words = foldSearchText(query)
        .split(" ")
        .map((word) => word.slice(0, 40))
        .filter((word) => word.length > 0);
    return [...new Set(words)].slice(0, 6);
}

/**
 * `LIKE` patterns (already `%…%`, escaped) matching `token` at edit distance one: a letter dropped
 * (typed one too many), a letter missing (`_` inserted), a wrong letter (`_` in its place) and two
 * neighbours swapped. Empty for words shorter than {@link TYPO_MIN_LENGTH}.
 */
export function typoPatterns(token: string): string[] {
    const chars = [...token];
    if (chars.length < TYPO_MIN_LENGTH || chars.length > TYPO_MAX_LENGTH) return [];
    const esc = (parts: string[]) => parts.map((part) => (part === ANY_ONE ? "_" : escapeLike(part))).join("");
    const out = new Set<string>();
    for (let i = 0; i < chars.length; i += 1) {
        out.add(`%${esc([...chars.slice(0, i), ...chars.slice(i + 1)])}%`);
        out.add(`%${esc([...chars.slice(0, i), ANY_ONE, ...chars.slice(i + 1)])}%`);
        if (i < chars.length - 1) {
            const swapped = [...chars];
            [swapped[i], swapped[i + 1]] = [swapped[i + 1]!, swapped[i]!];
            out.add(`%${esc(swapped)}%`);
        }
    }
    for (let i = 0; i <= chars.length; i += 1) out.add(`%${esc([...chars.slice(0, i), ANY_ONE, ...chars.slice(i)])}%`);
    out.delete(`%${escapeLike(token)}%`);
    return [...out];
}

/** Rows the ranked search reads: every product in this shop that passes the filters, with its folded fields. */
function baseSql(query: PickerQuery, bindings: Binding[]): string {
    const where: string[] = ["p.tenant_id = ?", "p.deleted_at IS NULL"];
    bindings.push(query.locale, String(currentTenantId()));
    if (query.status && query.status.length > 0) {
        where.push("p.status = ANY(?::text[])");
        bindings.push(`{${query.status.join(",")}}`);
    }
    if (query.type && query.type.length > 0) {
        where.push("p.type = ANY(?::text[])");
        bindings.push(`{${query.type.join(",")}}`);
    }
    if (query.inStock) where.push("p.stock_status <> 'outofstock'");
    if (query.category !== undefined) {
        where.push(`p.id IN (
            SELECT l.product_id FROM product_category_links l
             WHERE l.category_id IN (
                WITH RECURSIVE tree AS (
                    SELECT c.id FROM product_categories c WHERE c.id = ? AND c.tenant_id = p.tenant_id
                    UNION ALL
                    SELECT c.id FROM product_categories c JOIN tree ON c.parent_id = tree.id
                ) SELECT id FROM tree))`);
        bindings.push(query.category);
    }
    return `SELECT p.id, p.status, p.stock_status, p.updated_at,
            ${fold("tl.name")} AS name_l,
            ${fold("tfa.name")} AS name_fa,
            ${fold("ten.name")} AS name_en,
            ${fold("coalesce(tfa.slug, '') || ' ' || coalesce(ten.slug, '')")} AS slugs,
            ${fold("p.sku")} AS sku,
            ${fold("p.gtin")} AS gtin,
            ${fold(`(SELECT string_agg(coalesce(v.sku, '') || ' ' || coalesce(v.gtin, ''), ' ')
                       FROM product_variations v WHERE v.product_id = p.id AND v.deleted_at IS NULL)`)} AS vcodes,
            ${fold(`(SELECT string_agg(bt.name, ' ') FROM product_brand_links bl
                       JOIN product_brand_translations bt ON bt.brand_id = bl.brand_id
                      WHERE bl.product_id = p.id)`)} AS brands,
            ${fold(`(SELECT string_agg(ct.name, ' ') FROM product_category_links cl
                       JOIN product_category_translations ct ON ct.category_id = cl.category_id
                      WHERE cl.product_id = p.id)`)} AS cats,
            length(coalesce(tl.name, tfa.name, '')) AS name_length
       FROM products p
       LEFT JOIN product_translations tl ON tl.product_id = p.id AND tl.locale = ?
       LEFT JOIN product_translations tfa ON tfa.product_id = p.id AND tfa.locale = 'fa'
       LEFT JOIN product_translations ten ON ten.product_id = p.id AND ten.locale = 'en'
      WHERE ${where.join(" AND ")}`;
}

/** The haystack every query word must appear in. */
const HAYSTACK = `(name_l || ' ' || name_fa || ' ' || name_en || ' ' || slugs || ' ' || sku || ' ' || gtin || ' ' || vcodes || ' ' || brands || ' ' || cats)`;
const NAMES = `(name_l || ' ' || name_fa || ' ' || name_en)`;

/** Best-sellers of the last 90 days, the suggestions' and the tie-breakers' signal. */
const SALES_SQL = `(SELECT coalesce(sum(li.quantity), 0) FROM order_line_items li
                     WHERE li.product_id = b.id AND li.created_at > now() - interval '90 days')`;

const TIE_BREAK = `(b.status = 'publish') DESC, (b.stock_status <> 'outofstock') DESC, ${SALES_SQL} DESC, b.name_length ASC, b.id DESC`;

interface RankedId {
    id: string | number;
    rank: number;
    total: string | number;
}

/** The ranked page of ids for `tokens` (strict), or with one typo per long word (`fuzzy`). */
async function rankedIds(
    query: PickerQuery,
    tokens: string[],
    fuzzy: boolean,
    limit: number,
    offset: number,
): Promise<{ rows: RankedId[]; total: number }> {
    const baseBindings: Binding[] = [];
    const base = baseSql(query, baseBindings);
    /** Each word in every spelling it has across scripts (`آیفون` ≡ `iphone`), itself first. */
    const groups = tokens.map((token) => searchAlternates(token));
    const like = (value: string) => `%${escapeLike(value)}%`;
    const anyOf = (expression: string, group: string[]) => `(${group.map(() => `${expression} LIKE ?`).join(" OR ")})`;
    const full = tokens.join(" ");
    const compact = tokens.join("");
    /** The query as typed, and with every word in its other script (`آیفون 16` → `iphone 16`). */
    const phrases = [...new Set([full, groups.map((group) => group[1] ?? group[0]!).join(" ")])];
    const conditions: string[] = [];
    const conditionBindings: Binding[] = [];
    if (fuzzy) {
        for (const group of groups) {
            const patterns = typoPatterns(group[0]!);
            conditions.push(
                patterns.length === 0 ? anyOf(HAYSTACK, group) : `(${anyOf(HAYSTACK, group)} OR ${HAYSTACK} LIKE ANY(?::text[]))`,
            );
            conditionBindings.push(...group.map(like));
            if (patterns.length > 0) conditionBindings.push(toPgArray(patterns));
        }
    } else {
        const every = groups.map((group) => anyOf(HAYSTACK, group)).join(" AND ");
        conditions.push(`((${every}) OR replace(${NAMES}, ' ', '') LIKE ?)`);
        for (const group of groups) conditionBindings.push(...group.map(like));
        conditionBindings.push(like(compact));
    }
    const exact = escapeLike(full);
    const phraseCase = (template: string) => `(${phrases.map(() => template).join(" OR ")})`;
    const phraseBindings = (patterns: (phrase: string) => string[]) => phrases.flatMap((phrase) => patterns(escapeLike(phrase)));
    const rank = `CASE
        WHEN b.sku = ? OR b.gtin = ? OR (' ' || b.vcodes || ' ') LIKE ? THEN 0
        WHEN b.sku LIKE ? OR b.gtin LIKE ? OR (' ' || b.vcodes) LIKE ? THEN 1
        WHEN ${phraseCase("(b.name_l LIKE ? OR b.name_fa LIKE ? OR b.name_en LIKE ?)")} THEN 2
        WHEN ${phraseCase(`(' ' || ${NAMES}) LIKE ?`)} THEN 3
        WHEN ${groups.map((group) => anyOf(NAMES, group)).join(" AND ")} THEN 4
        WHEN replace(${NAMES}, ' ', '') LIKE ? THEN 4
        WHEN (b.sku || ' ' || b.gtin || ' ' || b.vcodes) LIKE ? THEN 5
        ELSE 6 END`;
    const rankBindings: Binding[] = [
        full,
        full,
        `% ${exact} %`,
        `${exact}%`,
        `${exact}%`,
        `% ${exact}%`,
        ...phraseBindings((phrase) => [`${phrase}%`, `${phrase}%`, `${phrase}%`]),
        ...phraseBindings((phrase) => [`% ${phrase}%`]),
        ...groups.flatMap((group) => group.map(like)),
        like(compact),
        `%${exact}%`,
    ];
    const sql = `WITH b AS (${base})
        SELECT b.id, ${rank} AS rank, count(*) OVER () AS total
          FROM b
         WHERE ${conditions.join(" AND ")}
         ORDER BY rank, ${TIE_BREAK}
         LIMIT ? OFFSET ?`;
    const result = await currentTrx().rawQuery<{ rows: RankedId[] }>(sql, [
        ...baseBindings,
        ...rankBindings,
        ...conditionBindings,
        limit,
        offset,
    ]);
    if (result.rows.length > 0) return { rows: result.rows, total: Number(result.rows[0]!.total) };
    /** Past the last page the window count is absent: ask for the first row to learn the total. */
    const total = offset > 0 ? (await rankedIds(query, tokens, fuzzy, 1, 0)).total : 0;
    return { rows: [], total };
}

function toPgArray(values: readonly string[]): string {
    return `{${values.map((value) => `"${value.replace(/["\\]/g, (char) => `\\${char}`)}"`).join(",")}}`;
}

/** Suggestions for an empty query: best-sellers, then recently updated. */
async function suggestedIds(query: PickerQuery, limit: number, offset: number): Promise<{ rows: RankedId[]; total: number }> {
    const bindings: Binding[] = [];
    const base = baseSql(query, bindings);
    const sql = `WITH b AS (${base})
        SELECT b.id, 0 AS rank, count(*) OVER () AS total FROM b
         ORDER BY ${SALES_SQL} DESC, (b.status = 'publish') DESC, b.updated_at DESC, b.id DESC
         LIMIT ? OFFSET ?`;
    const result = await currentTrx().rawQuery<{ rows: RankedId[] }>(sql, [...bindings, limit, offset]);
    return { rows: result.rows, total: result.rows.length > 0 ? Number(result.rows[0]!.total) : 0 };
}

interface DetailRow {
    id: string | number;
    type: string;
    status: string;
    deleted: boolean;
    sku: string | null;
    gtin: string | null;
    regular_price: string | number | null;
    sale_price: string | number | null;
    current_price: string | number | null;
    stock_status: string;
    name: string | null;
    fa_name: string | null;
    en_name: string | null;
    image: { url: string | null; attributes: unknown } | null;
    variation_count: string | number;
    price_min: string | number | null;
    price_max: string | number | null;
    stock_quantity: string | number | null;
    brand: string | null;
    category: string | null;
    matched_variation: { id: number; sku: string | null } | null;
}

/** A version's live price: its sale inside its window, else its regular price, else the parent's. */
const VARIATION_PRICE = `CASE WHEN v.sale_price IS NOT NULL
        AND (v.sale_starts_at IS NULL OR v.sale_starts_at <= now())
        AND (v.sale_ends_at IS NULL OR v.sale_ends_at >= now())
      THEN v.sale_price ELSE coalesce(v.regular_price, p.regular_price) END`;

/** The API's stock vocabulary (`in_stock` / `out_of_stock` / `on_backorder`); unknown or missing is in stock. */
function stockOf(value: string | null | undefined): StorefrontStockStatus {
    return isStockStatus(value) ? toStorefrontStockStatus(value) : "in_stock";
}

function num(value: string | number | null | undefined): number | null {
    if (value === null || value === undefined) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

/** The picker rows for `ids`, in that order. `full` (folded query) finds the version a code matched. */
async function describe(ids: number[], locale: string, full: string | null): Promise<Map<number, DetailRow>> {
    if (ids.length === 0) return new Map();
    const exact = full === null ? null : escapeLike(full);
    const result = await currentTrx().rawQuery<{ rows: DetailRow[] }>(
        `SELECT p.id, p.type, p.status, (p.deleted_at IS NOT NULL) AS deleted, p.sku, p.gtin,
                p.regular_price, p.sale_price, p.current_price, p.stock_status,
                tl.name, tfa.name AS fa_name, ten.name AS en_name,
                (SELECT json_build_object('url', m.url, 'attributes', m.attributes)
                   FROM product_images pi JOIN media m ON m.id = pi.media_id
                  WHERE pi.product_id = p.id ORDER BY pi.position, pi.id LIMIT 1) AS image,
                (SELECT count(*) FROM product_variations v WHERE v.product_id = p.id AND v.deleted_at IS NULL) AS variation_count,
                (SELECT min(${VARIATION_PRICE}) FROM product_variations v WHERE v.product_id = p.id AND v.deleted_at IS NULL) AS price_min,
                (SELECT max(${VARIATION_PRICE}) FROM product_variations v WHERE v.product_id = p.id AND v.deleted_at IS NULL) AS price_max,
                (SELECT sum(i.stock_quantity) FROM inventory_items i WHERE i.product_id = p.id AND i.manage_stock) AS stock_quantity,
                (SELECT bt.name FROM product_brand_links bl
                   JOIN product_brand_translations bt ON bt.brand_id = bl.brand_id
                  WHERE bl.product_id = p.id ORDER BY (bt.locale = ?) DESC, bl.brand_id LIMIT 1) AS brand,
                (SELECT ct.name FROM product_category_links cl
                   JOIN product_category_translations ct ON ct.category_id = cl.category_id
                  WHERE cl.product_id = p.id ORDER BY (ct.locale = ?) DESC, cl.category_id LIMIT 1) AS category,
                ${
                    exact === null
                        ? "NULL"
                        : `(SELECT json_build_object('id', v.id, 'sku', v.sku) FROM product_variations v
                             WHERE v.product_id = p.id AND v.deleted_at IS NULL
                               AND (${fold("v.sku")} LIKE ? OR ${fold("v.gtin")} = ?)
                             ORDER BY (${fold("v.sku")} = ?) DESC, v.id LIMIT 1)`
                } AS matched_variation
           FROM products p
           LEFT JOIN product_translations tl ON tl.product_id = p.id AND tl.locale = ?
           LEFT JOIN product_translations tfa ON tfa.product_id = p.id AND tfa.locale = 'fa'
           LEFT JOIN product_translations ten ON ten.product_id = p.id AND ten.locale = 'en'
          WHERE p.tenant_id = ? AND p.id = ANY(?::bigint[])`,
        [
            locale,
            locale,
            ...(exact === null || full === null ? [] : [`${exact}%`, full, full]),
            locale,
            String(currentTenantId()),
            `{${ids.join(",")}}`,
        ],
    );
    return new Map(result.rows.map((row) => [Number(row.id), row]));
}

/** Why a search returned the row, from its rank (see the module doc). */
function matchOf(rank: number, matchedVariation: DetailRow["matched_variation"]): PickerMatch {
    if (rank <= 1 || rank === 5) return matchedVariation === null ? "code" : "variation";
    if (rank <= 4) return "name";
    return "other";
}

function toRow(row: DetailRow, locale: string, rank: number | null): PickerProductRow {
    const id = Number(row.id);
    const primary = row.name || row.fa_name || row.en_name || row.sku || `#${id}`;
    const other = locale === "fa" ? row.en_name : row.fa_name;
    const variable = row.type === "variable" && Number(row.variation_count) > 0;
    const price = variable ? num(row.price_min) : num(row.current_price ?? row.sale_price ?? row.regular_price);
    const priceMax = variable ? num(row.price_max) : null;
    return {
        id,
        type: row.type,
        status: row.status,
        deleted: Boolean(row.deleted),
        name: primary,
        name_secondary: other && other.trim() !== "" && other !== primary ? other : null,
        sku: row.sku,
        gtin: row.gtin,
        thumbnail_url: pickVariantUrl(row.image, "thumbnail"),
        regular_price: num(row.regular_price),
        sale_price: num(row.sale_price),
        price,
        price_max: priceMax !== null && priceMax !== price ? priceMax : null,
        stock_status: stockOf(row.stock_status),
        stock_quantity: num(row.stock_quantity),
        variation_count: Number(row.variation_count),
        brand: row.brand,
        category: row.category,
        match: rank === null ? null : matchOf(rank, row.matched_variation),
        matched_variation: rank === null ? null : row.matched_variation,
    };
}

/** The picker endpoint: search, suggestions or ids (see the module doc). */
export async function searchPickerProducts(query: PickerQuery): Promise<PickerResult> {
    const limit = Math.min(Math.max(query.limit ?? PICKER_DEFAULT_LIMIT, 1), PICKER_MAX_LIMIT);
    const page = Math.max(query.page ?? 1, 1);
    const offset = (page - 1) * limit;

    if (query.ids !== undefined && query.ids.length > 0) {
        const ids = [...new Set(query.ids)].slice(0, PICKER_MAX_IDS);
        const rows = await describe(ids, query.locale, null);
        const data = ids.flatMap((id) => {
            const row = rows.get(id);
            return row === undefined ? [] : [toRow(row, query.locale, null)];
        });
        return { data, meta: { page: 1, limit: ids.length, total: data.length, lastPage: 1, mode: "ids", fuzzy: false } };
    }

    const tokens = pickerTokens(query.q ?? "");
    let fuzzy = false;
    let ranked: { rows: RankedId[]; total: number };
    if (tokens.length === 0) {
        ranked = await suggestedIds(query, limit, offset);
    } else {
        ranked = await rankedIds(query, tokens, false, limit, offset);
        if (ranked.total === 0 && tokens.some((token) => typoPatterns(token).length > 0)) {
            const relaxed = await rankedIds(query, tokens, true, limit, offset);
            if (relaxed.total > 0) {
                ranked = relaxed;
                fuzzy = true;
            }
        }
    }

    const ids = ranked.rows.map((row) => Number(row.id));
    const details = await describe(ids, query.locale, tokens.length > 0 ? tokens.join(" ") : null);
    const data = ranked.rows.flatMap((ranking) => {
        const row = details.get(Number(ranking.id));
        return row === undefined ? [] : [toRow(row, query.locale, tokens.length > 0 ? Number(ranking.rank) : null)];
    });
    return {
        data,
        meta: {
            page,
            limit,
            total: ranked.total,
            lastPage: Math.max(1, Math.ceil(ranked.total / limit)),
            mode: tokens.length === 0 ? "suggest" : "search",
            fuzzy,
        },
    };
}

interface VariationDetailRow {
    id: string | number;
    sku: string | null;
    gtin: string | null;
    status: string;
    image: { url: string | null; attributes: unknown } | null;
    regular_price: string | number | null;
    sale_price: string | number | null;
    price: string | number | null;
    stock_status: string | null;
    stock_quantity: string | number | null;
    managed: boolean | null;
    label: string | null;
}

/**
 * A product's versions for the picker's second step (order lines): label from the pinned terms
 * («مشکی / 256GB»), codes, live price, stock and image. Trashed versions are left out. `null` when
 * the product is not this shop's.
 */
export async function pickerVariations(productId: number, locale: string): Promise<PickerVariationRow[] | null> {
    const trx = currentTrx();
    const tenantId = String(currentTenantId());
    const owner = await trx.from("products").where("tenant_id", tenantId).where("id", productId).select("id").first();
    if (!owner) return null;
    const result = await trx.rawQuery<{ rows: VariationDetailRow[] }>(
        `SELECT v.id, v.sku, v.gtin, v.status, v.regular_price, v.sale_price,
                ${VARIATION_PRICE} AS price,
                (SELECT json_build_object('url', m.url, 'attributes', m.attributes) FROM media m WHERE m.id = v.image_media_id) AS image,
                (SELECT i.stock_status FROM inventory_items i WHERE i.variation_id = v.id ORDER BY i.id LIMIT 1) AS stock_status,
                (SELECT sum(i.stock_quantity) FROM inventory_items i WHERE i.variation_id = v.id AND i.manage_stock) AS stock_quantity,
                (SELECT string_agg(coalesce(tt.name, tf.name), ' / ' ORDER BY va.attribute_id)
                   FROM product_variation_attributes va
                   LEFT JOIN product_attribute_term_translations tt ON tt.term_id = va.term_id AND tt.locale = ?
                   LEFT JOIN product_attribute_term_translations tf ON tf.term_id = va.term_id AND tf.locale = 'fa'
                  WHERE va.variation_id = v.id AND va.term_id IS NOT NULL) AS label
           FROM product_variations v
           JOIN products p ON p.id = v.product_id
          WHERE v.tenant_id = ? AND v.product_id = ? AND v.deleted_at IS NULL
          ORDER BY v.menu_order, v.id`,
        [locale, tenantId, productId],
    );
    return result.rows.map((row) => ({
        id: Number(row.id),
        label: row.label && row.label.trim() !== "" ? row.label : null,
        sku: row.sku,
        gtin: row.gtin,
        status: row.status,
        thumbnail_url: pickVariantUrl(row.image, "thumbnail"),
        regular_price: num(row.regular_price),
        sale_price: num(row.sale_price),
        price: num(row.price),
        stock_status: stockOf(row.stock_status),
        stock_quantity: num(row.stock_quantity),
    }));
}
