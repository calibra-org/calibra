import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";

/** What a table held when its list was last settled, so its next loading state is the same size. */
export interface ExpectedRows {
    rows: number;
    total: number;
    /** The header cells' widths in px, for a table whose columns size to their content. */
    widths?: readonly number[];
}

const STORAGE_KEY = "admin.dataTable.expectedRows";
/** The oldest tables are forgotten past this many. */
const REMEMBERED_MAX = 200;

/** Address parameters that open something over the list instead of changing it. */
const OVERLAY_PARAMS = ["sheets", "sheet"];

/**
 * One view of one table of one shop: the address, its query (a tab, a page, a date range each hold
 * their own number of rows) and the table's name, since a page may hold two.
 */
export function expectedRowsKey(pathname: string, query: string, table: string | undefined): string {
    const params = new URLSearchParams(query);
    for (const name of OVERLAY_PARAMS) params.delete(name);
    params.sort();
    return `${pathname}?${params.toString()}#${table ?? ""}`;
}

export function parseExpectedRows(raw: string | null): Record<string, ExpectedRows> {
    try {
        const value: unknown = JSON.parse(raw ?? "{}");
        if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
        const valid = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0;
        return Object.fromEntries(
            Object.entries(value as Record<string, ExpectedRows | null>).filter(
                (entry): entry is [string, ExpectedRows] =>
                    valid(entry[1]?.rows) &&
                    valid(entry[1]?.total) &&
                    (entry[1]?.widths === undefined || (Array.isArray(entry[1].widths) && entry[1].widths.every(valid))),
            ),
        );
    } catch {
        return {};
    }
}

let memory: Record<string, ExpectedRows> | undefined;

function read(): Record<string, ExpectedRows> {
    if (memory === undefined) {
        try {
            memory = parseExpectedRows(window.localStorage.getItem(STORAGE_KEY));
        } catch {
            memory = {};
        }
    }
    return memory;
}

export function rememberRows(all: Record<string, ExpectedRows>, key: string, next: ExpectedRows): Record<string, ExpectedRows> {
    const { [key]: _old, ...rest } = all;
    return Object.fromEntries([...Object.entries(rest), [key, next] as const].slice(-REMEMBERED_MAX));
}

const LATE_MEASURE_MS = 1000;

const subscribeNothing = () => () => {};

/**
 * The table's size when it was last settled, `undefined` for a table never seen here (and in the
 * server's HTML). `settled` is the size to remember, or `null` while loading or under a filter.
 * `measure` reads the settled header's widths.
 */
export function useExpectedRows(
    table: string | undefined,
    settled: { rows: number; total: number } | null,
    measure?: () => readonly number[] | undefined,
): ExpectedRows | undefined {
    const key = expectedRowsKey(usePathname() ?? "", useSearchParams()?.toString() ?? "", table);
    const expected = useSyncExternalStore(
        subscribeNothing,
        () => read()[key],
        () => undefined,
    );
    const rows = settled?.rows;
    const total = settled?.total;
    const measureRef = useRef(measure);
    useEffect(() => {
        measureRef.current = measure;
    });
    useEffect(() => {
        if (rows === undefined || total === undefined) return;
        const remember = () => {
            const widths = measureRef.current?.();
            const known = read()[key];
            if (known?.rows === rows && known.total === total && String(known.widths) === String(widths)) return;
            memory = rememberRows(read(), key, { rows, total, widths });
            try {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
            } catch {
                /** Private mode or a full store: this tab still remembers. */
            }
        };
        remember();
        if (measureRef.current === undefined) return;
        /** Fonts and names from other queries can still widen a column just after the rows land. */
        const late = window.setTimeout(remember, LATE_MEASURE_MS);
        return () => window.clearTimeout(late);
    }, [key, rows, total]);
    return expected;
}

/** The header cells' widths, `undefined` where one is not drawn (a phone hides columns, or the whole table). */
export function measureHeader(head: HTMLTableRowElement | null): number[] | undefined {
    if (head === null) return undefined;
    const widths = [...head.cells].map((cell) => Math.round(cell.getBoundingClientRect().width));
    return widths.every((width) => width > 0) ? widths : undefined;
}
