import type { ParsedTableViewQuery } from "./types.js";

type FilterGroups<F extends string> = Pick<ParsedTableViewQuery<F, string>, "filter" | "filterOr">;

/**
 * The query's `filter` and `filterOr` groups without any entry on `field`. A count endpoint whose
 * buckets are that field (status tabs grouped by `status`) takes the list's filters through this,
 * so the scope (one product, one customer) applies while the tab's own filter does not.
 */
export function withoutField<F extends string>(query: Partial<FilterGroups<F>>, field: F): FilterGroups<F> {
    const drop = (group: FilterGroups<F>["filter"] | undefined): FilterGroups<F>["filter"] => {
        const out: FilterGroups<F>["filter"] = {};
        for (const [key, entry] of Object.entries(group ?? {}) as [F, FilterGroups<F>["filter"][F]][]) {
            if (key !== field) out[key] = entry;
        }
        return out;
    };
    return { filter: drop(query.filter), filterOr: drop(query.filterOr) };
}
