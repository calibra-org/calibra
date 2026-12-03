import { serializeTableViewQuery } from "./serialize";
import { EMPTY_TABLE_VIEW_QUERY, type TableViewFilter, type TableViewSort } from "./types";

/**
 * Every list page another screen deep-links into. A link into a list goes through
 * {@link listHref} with one of these, so the URL always speaks the list's own grammar.
 */
export type ListRoute =
    | "/orders"
    | "/products"
    | "/products/reviews"
    | "/customers"
    | "/coupons"
    | "/returns"
    | "/pages"
    | "/tax/rates";

/** A list's own top-level params next to the grammar (`?category=12` on products, `?q=` …). */
export type ListHrefExtra = string | number | boolean | ReadonlyArray<string | number>;

export interface ListHrefInput {
    filter?: TableViewFilter[];
    filterOr?: TableViewFilter[];
    sort?: TableViewSort[];
    /** Endpoint extras the list reads through `useTableView({ extras })`; arrays join with commas. */
    extras?: Record<string, ListHrefExtra | undefined>;
}

/**
 * The one way to link into a filtered list: the list route plus its query in the TableView wire
 * grammar (`filter[]=field:op:value`, `sort[]=…`), serialised by the same {@link serializeTableViewQuery}
 * the list's own `useTableView` writes with. So the list reads back exactly the filter the link
 * meant, and a scoped list (one product's reviews, one customer's orders) shows its scope.
 *
 * ```ts
 * listHref("/products/reviews", { filter: [{ field: "product_id", op: "in", value: [id] }] });
 * // → "/products/reviews?filter%5B%5D=product_id%3Ain%3A1133"
 * ```
 *
 * Never hand-write `?product=` / `?customer_id=` style params: a list ignores what its grammar does
 * not declare, so such a link silently shows the whole list. `list-links.test.ts` guards this.
 */
export function listHref(route: ListRoute, input: ListHrefInput = {}): string {
    const params = new URLSearchParams();
    const query = {
        ...EMPTY_TABLE_VIEW_QUERY,
        filter: input.filter ?? [],
        filterOr: input.filterOr ?? [],
        sort: input.sort ?? [],
    };
    for (const [key, value] of serializeTableViewQuery(query)) params.append(key, value);
    for (const [key, value] of Object.entries(input.extras ?? {})) {
        if (value === undefined) continue;
        const serialized = Array.isArray(value) ? value.join(",") : String(value);
        if (serialized.length > 0) params.set(key, serialized);
    }
    const qs = params.toString();
    return qs.length === 0 ? route : `${route}?${qs}`;
}

/** A record scope: the list narrowed to the rows of one record (`product_id in [12]`). */
export function scopeFilter(field: string, id: number): TableViewFilter {
    return { field, op: "in", value: [id] };
}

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
