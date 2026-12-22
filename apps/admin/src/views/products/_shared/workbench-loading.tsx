"use client";

import { useRef } from "react";

import { measureHeader, useExpectedRows } from "#/components/ui/data-grid/expected-rows";
import { Skeleton } from "#/components/ui/skeleton";
import { cn } from "#/lib/utils";

/** Rows drawn for a list never seen here: about the card's height. */
const FIRST_VISIT_ROWS = 10;
/** Past the first screenful, one empty block of the same height. */
const DRAWN_MAX = 24;
/** `h-11`, every workbench row. */
const ROW_HEIGHT = 44;

const WIDTHS = ["w-2/5", "w-3/5", "w-1/2", "w-1/3"];

/**
 * What a workbench list needs to load in place: how many rows it held last time (`0` for a list that
 * was empty) and its columns' widths. Put `headRef` on the header's `<tr>`, so the settled widths are
 * remembered. A phone hides columns, so its widths are never used.
 */
export function useWorkbenchLoading(isLoading: boolean, isFiltered: boolean, total: number) {
    const headRef = useRef<HTMLTableRowElement>(null);
    const expected = useExpectedRows("workbench", isLoading || isFiltered ? null : { rows: total, total }, () =>
        measureHeader(headRef.current),
    );
    return { headRef, rows: expected?.rows ?? FIRST_VISIT_ROWS, widths: isLoading ? expected?.widths : undefined };
}

/** Holds the loading table's columns at their remembered widths. */
export function WorkbenchLoadingColumns({ widths }: { widths: readonly number[] | undefined }) {
    if (widths === undefined) return null;
    return (
        <colgroup>
            {widths.map((width, index) => (
                // oxlint-disable-next-line react/no-array-index-key -- a column's position is its identity here
                <col key={index} style={{ width }} />
            ))}
        </colgroup>
    );
}

/**
 * The first load's rows, under the list's real header: `cells` are the class names of the real row's
 * `<td>`s (the checkbox first, the actions last), so every column keeps its place when the data lands.
 */
export function WorkbenchLoadingRows({ count, cells }: { count: number; cells: readonly string[] }) {
    const drawn = Math.min(count, DRAWN_MAX);
    return (
        <tbody aria-busy="true">
            {Array.from({ length: drawn }, (_, row) => (
                // oxlint-disable-next-line react/no-array-index-key -- deterministic skeleton order
                <tr key={row} aria-hidden="true" className="h-11 border-border-subtle border-b last:border-b-0">
                    {cells.map((cell, index) => (
                        <td key={`${index}-${cell}`} className={cell}>
                            {index === 0 ? <Skeleton className="size-4 rounded-sm" /> : null}
                            {index > 0 && index < cells.length - 1 ? (
                                <Skeleton
                                    className={cn(
                                        "h-3",
                                        cell.includes("max-w-0")
                                            ? WIDTHS[(row + index) % WIDTHS.length]
                                            : "inline-block w-8 align-middle",
                                    )}
                                />
                            ) : null}
                            {/** The two row actions' room (24px each), which sizes the column. */}
                            {index === cells.length - 1 ? <span className="inline-block w-12.5" /> : null}
                        </td>
                    ))}
                </tr>
            ))}
            {count > drawn ? <tr aria-hidden="true" style={{ height: (count - drawn) * ROW_HEIGHT }} /> : null}
        </tbody>
    );
}
