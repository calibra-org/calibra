/**
 * Response budgets (`docs/mcp.md` §6.5): a result targets ≤ 8,000 tokens (≈ 24 KB of JSON) and never
 * passes 12,000 (≈ 36 KB). Over the target a list is cut between items, never inside one, and the
 * result says so with `truncated: true` and a narrowing hint.
 */

/** ≈ 8,000 tokens of JSON. */
export const TARGET_BYTES = 24_000;
/** ≈ 12,000 tokens of JSON. */
export const HARD_CAP_BYTES = 36_000;
/** The text block's cap (§5.1). */
export const TEXT_MAX_CHARS = 1_500;

export const NARROW_HINT = "narrow by status, date or category";

function bytes(value: unknown): number {
    return Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
}

/**
 * The longest prefix of `items` whose result (`build(prefix)`) fits `budget` bytes, at least one
 * item when one fits the hard cap. Returns the kept items and whether any were cut.
 */
export function fitItems<T, R>(
    items: readonly T[],
    build: (kept: readonly T[]) => R,
    budget = TARGET_BYTES,
): { kept: T[]; truncated: boolean } {
    if (bytes(build(items)) <= budget) return { kept: [...items], truncated: false };
    let low = 0;
    let high = items.length;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (bytes(build(items.slice(0, mid))) <= budget) low = mid;
        else high = mid - 1;
    }
    if (low === 0 && items.length > 0 && bytes(build(items.slice(0, 1))) <= HARD_CAP_BYTES) low = 1;
    return { kept: items.slice(0, low), truncated: true };
}

/** Cut a text block to {@link TEXT_MAX_CHARS}. */
export function capText(text: string): string {
    return text.length > TEXT_MAX_CHARS ? `${text.slice(0, TEXT_MAX_CHARS - 1)}…` : text;
}
