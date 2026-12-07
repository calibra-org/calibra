import type { HttpContext } from "@adonisjs/core/http";

import { listProducts } from "#controllers/catalog/products_controller";
import { alternatesSql, queryAlternates } from "#services/search/aliases";
import { suggestHits } from "#services/search/product_search";
import { likeNeedles, searchQuery } from "#services/search/text";
import { currentTenantId, currentTrx, ensureTenantTrx } from "#services/tenant_context";

/** A category or brand a suggestion offers: `slug` (request locale, falling back) is its URL value. */
interface SuggestionTerm {
    id: number;
    name: string;
    slug: string;
}

/** The shortest query worth suggesting for (after folding). */
const MIN_QUERY = 2;
const MAX_PRODUCTS = 10;
const DEFAULT_PRODUCTS = 6;
const CATEGORY_LIMIT = 3;
const BRAND_LIMIT = 2;

const TERM_TABLES = {
    categories: { translations: "product_category_translations", key: "category_id" },
    brands: { translations: "product_brand_translations", key: "brand_id" },
} as const;

/** `ids` in their given order with their name + slug in `locale` (then fa, then en); unnamed ones dropped. */
async function termsFor(table: keyof typeof TERM_TABLES, ids: number[], locale: string): Promise<SuggestionTerm[]> {
    if (ids.length === 0) return [];
    const { translations, key } = TERM_TABLES[table];
    const rows = (await currentTrx()
        .from(translations)
        .where("tenant_id", String(currentTenantId()))
        .whereIn(key, ids)
        .select(`${key} as id`, "locale", "name", "slug")) as Array<{
        id: string | number;
        locale: string;
        name: string;
        slug: string;
    }>;
    const order = [locale, "fa", "en"];
    const best = new Map<number, (typeof rows)[number]>();
    for (const row of rows) {
        const id = Number(row.id);
        const current = best.get(id);
        const rank = (value: string) => (order.indexOf(value) === -1 ? order.length : order.indexOf(value));
        if (!current || rank(row.locale) < rank(current.locale)) best.set(id, row);
    }
    return ids.flatMap((id) => {
        const row = best.get(id);
        return row && row.name ? [{ id, name: row.name, slug: row.slug }] : [];
    });
}

/**
 * Postgres fallback for categories / brands: the ones whose name (any locale) contains the query
 * (`likeNeedles`: escaped, capped), or every query word in one of its cross-script spellings.
 */
async function matchTermIds(
    table: keyof typeof TERM_TABLES,
    needles: string[],
    alternates: string[][] | null,
    limit: number,
): Promise<number[]> {
    const { translations, key } = TERM_TABLES[table];
    const crossScript = alternates ? alternatesSql(["name"], alternates) : null;
    const rows = (await currentTrx()
        .from(translations)
        .where("tenant_id", String(currentTenantId()))
        .where((query) => {
            for (const needle of needles) query.orWhereILike("name", needle);
            if (crossScript) query.orWhereRaw(crossScript.sql, crossScript.bindings);
        })
        .distinct(key)
        .limit(limit)) as Array<Record<string, string | number>>;
    return rows.map((row) => Number(row[key]));
}

export default class SearchController {
    /**
     * `GET /api/v1/search/suggest?q=…&limit=6` — search-as-you-type for the storefront header: the
     * best product cards (card projection, current prices from the catalog), up to three categories
     * and two brands, matched typo-tolerantly by the shop's Meilisearch index. When the engine cannot
     * answer, the same shape comes from Postgres substring matches (`engine: "database"`). Live (not
     * cached): queries are long-tail; the product cards themselves come from the cached listing.
     */
    async suggest(ctx: HttpContext) {
        const locale = ctx.i18n.locale;
        const raw = ctx.request.input("q");
        const query = searchQuery(raw);
        const limit = Math.min(
            MAX_PRODUCTS,
            Math.max(1, Number(ctx.request.input("limit", DEFAULT_PRODUCTS)) || DEFAULT_PRODUCTS),
        );
        if (query.length < MIN_QUERY) {
            return { data: { engine: "none", products: [], categories: [], brands: [] } };
        }
        await ensureTenantTrx();

        const hits = await suggestHits(currentTenantId(), query, {
            products: limit,
            categories: CATEGORY_LIMIT,
            brands: BRAND_LIMIT,
        });
        if (hits !== null) {
            return {
                data: {
                    engine: "meilisearch",
                    products: await this.cards(hits.products, locale),
                    categories: await termsFor("categories", hits.categories, locale),
                    brands: await termsFor("brands", hits.brands, locale),
                },
            };
        }

        /** Postgres: the listing's substring search for products, name matches for the terms. */
        const original = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
        const needles = likeNeedles(original || query);
        const alternates = queryAlternates(original || query);
        const params: Record<string, unknown> = { search: original || query, limit, fields: "card" };
        const listing = await listProducts((key, fallback) => params[key] ?? fallback, locale);
        return {
            data: {
                engine: "database",
                products: listing.data,
                categories: await termsFor(
                    "categories",
                    await matchTermIds("categories", needles, alternates, CATEGORY_LIMIT),
                    locale,
                ),
                brands: await termsFor("brands", await matchTermIds("brands", needles, alternates, BRAND_LIMIT), locale),
            },
        };
    }

    /** Published product cards for `ids`, in that order (through the cached listing, by id set). */
    private async cards(ids: number[], locale: string) {
        if (ids.length === 0) return [];
        const params: Record<string, unknown> = { include: ids.join(","), limit: ids.length, fields: "card" };
        const listing = await listProducts((key, fallback) => params[key] ?? fallback, locale);
        const byId = new Map(listing.data.map((product) => [Number((product as { id: number }).id), product]));
        return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    }
}
