import type { AdminCategory } from "#/lib/types";

/**
 * Per-category sum of `productCount` over the category and every descendant. A product filed under
 * several descendants counts once per category, so this is an upper bound, labelled as such in the
 * UI. The tree's ordering, flattening and drag rules are entity-neutral and live in
 * `#/components/ui/sortable-tree`.
 */
export function sumSubtreeProducts(rows: readonly AdminCategory[]): Map<number, number> {
    const byParent = new Map<number | null, AdminCategory[]>();
    for (const row of rows) {
        const bucket = byParent.get(row.parentId);
        if (bucket === undefined) byParent.set(row.parentId, [row]);
        else bucket.push(row);
    }
    const cache = new Map<number, number>();
    const sum = (row: AdminCategory): number => {
        const cached = cache.get(row.id);
        if (cached !== undefined) return cached;
        cache.set(row.id, row.productCount);
        let total = row.productCount;
        for (const kid of byParent.get(row.id) ?? []) total += sum(kid);
        cache.set(row.id, total);
        return total;
    };
    for (const row of rows) sum(row);
    return cache;
}
