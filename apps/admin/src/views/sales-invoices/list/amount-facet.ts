import type { TableViewFilter } from "#/lib/table-view";

/** The amount filter's ranges in Rial, as `[from, to)`; `null` is open. */
export const AMOUNT_RANGES = {
    under1m: [null, 10_000_000],
    "1to5m": [10_000_000, 50_000_000],
    "5to20m": [50_000_000, 200_000_000],
    over20m: [200_000_000, null],
} as const satisfies Record<string, readonly [number | null, number | null]>;
export type AmountRange = keyof typeof AMOUNT_RANGES;
export const AMOUNT_RANGE_KEYS = Object.keys(AMOUNT_RANGES) as AmountRange[];

const FIELD = "grand_total";

/** The filters with the amount range replaced (`null` clears it). */
export function withAmountRange(filters: readonly TableViewFilter[], range: AmountRange | null): TableViewFilter[] {
    const others = filters.filter((entry) => entry.field !== FIELD);
    if (range === null) return others;
    const [from, to] = AMOUNT_RANGES[range];
    if (from === null) return [...others, { field: FIELD, op: "lt", value: to }];
    if (to === null) return [...others, { field: FIELD, op: "gte", value: from }];
    return [...others, { field: FIELD, op: "between", value: [from, to - 1] }];
}

/** The range the query is filtered to, read back from the URL. */
export function amountRangeFrom(filters: readonly TableViewFilter[]): AmountRange | null {
    const entry = filters.find((row) => row.field === FIELD);
    if (entry === undefined) return null;
    const match = AMOUNT_RANGE_KEYS.find((key) => {
        const [expected] = withAmountRange([], key);
        return expected?.op === entry.op && String(expected.value) === String(entry.value);
    });
    return match ?? null;
}
