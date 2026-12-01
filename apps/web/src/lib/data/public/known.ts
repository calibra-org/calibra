/**
 * Which list keys may enter the shared cache. A list key is built from the visitor's URL
 * (`/products?brand=…`, `/api/products?category=…`), so a key holding a value the shop does not have
 * is a new entry nobody else will ever read: endless random values would fill the shared store and
 * push out every shop's real pages (security review finding 1). A list is cached only when each of
 * its taxonomy values names something the shop has (its cached categories, brands, attribute terms);
 * anything else is read live. Pure: the taxonomy is an argument.
 */

/** The taxonomy a list key is checked against (ids and localized slugs). */
export interface KnownTaxonomy {
    categories: readonly { id: number; slug?: string | null }[];
    brands: readonly { id: number; slug?: string | null }[];
    attributes: readonly { attribute: { code?: string | null }; terms: readonly { slug?: string | null }[] }[];
}

/** The list-query fields a visitor controls through the URL. */
export interface ListTaxonomyQuery {
    category?: string | number | null;
    brand?: string | number | null;
    tag?: string | number | null;
    attribute?: string | null;
    attribute_term?: string | null;
}

function names(rows: readonly { id: number; slug?: string | null }[], value: string | number): boolean {
    const text = String(value);
    if (/^\d+$/.test(text)) return rows.some((row) => row.id === Number(text));
    return rows.some((row) => row.slug === text);
}

/**
 * Whether every taxonomy value in `query` names something the shop has. A `tag` is never checked
 * against anything (the storefront loads no tag list), so a tagged list is never shared.
 */
export function isKnownListQuery(query: ListTaxonomyQuery, taxonomy: KnownTaxonomy): boolean {
    if (query.tag !== undefined && query.tag !== null) return false;
    if (query.category !== undefined && query.category !== null && !names(taxonomy.categories, query.category)) return false;
    if (query.brand !== undefined && query.brand !== null && !names(taxonomy.brands, query.brand)) return false;
    const attribute = query.attribute ?? null;
    const term = query.attribute_term ?? null;
    if (attribute === null && term === null) return true;
    if (attribute === null || term === null) return false;
    const entry = taxonomy.attributes.find((row) => row.attribute.code === attribute);
    return entry !== undefined && entry.terms.some((row) => row.slug === term);
}

/** Whether a list needs the taxonomy check at all (no taxonomy value = nothing to check). */
export function hasTaxonomyValues(query: ListTaxonomyQuery): boolean {
    return [query.category, query.brand, query.tag, query.attribute, query.attribute_term].some(
        (value) => value !== undefined && value !== null,
    );
}
