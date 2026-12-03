import type { TableViewFilter } from "./types";

/**
 * Links into a list come from the route table: a list page is a `defineListRoute`, whose search is
 * the TableView wire grammar serialised by the same codec the list's `useTableView` reads with.
 *
 * ```ts
 * routes.products.reviews.generate(undefined, { filter: [scopeFilter("product_id", id)] });
 * // → "/products/reviews?filter%5B%5D=product_id%3Ain%3A1133"
 * ```
 *
 * Never hand-write `?product=` / `?customer_id=` style params: a list ignores what its grammar does
 * not declare, so such a link silently shows the whole list. `list-links.test.ts` guards this. This
 * module keeps the scope helpers a scoped list reads its scope back with.
 */

/** A record scope: the list narrowed to the rows of one record (`product_id in [12]`). */
export { scopeFilter } from "@raayti/shared/routes";

/**
 * The record a list is scoped to on `field`: the id when the filter names exactly one (`eq 12` or
 * `in [12]`), else `null`. Two or more ids are an ordinary facet selection, not a scope.
 */
export function scopeIdFrom(filters: readonly TableViewFilter[], field: string): number | null {
    const entry = filters.find((f) => f.field === field);
    if (entry === undefined) return null;
    let raw: unknown = null;
    if (entry.op === "eq") raw = entry.value;
    else if (entry.op === "in" && Array.isArray(entry.value) && entry.value.length === 1) raw = entry.value[0];
    const id = Number(raw);
    return raw !== null && Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** The query's filters without any entry on `field` (what «نمایش همه» writes back). */
export function withoutScope(filters: readonly TableViewFilter[], field: string): TableViewFilter[] {
    return filters.filter((f) => f.field !== field);
}
