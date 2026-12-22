"use client";

import type { CSSProperties } from "react";

import { Skeleton } from "#/components/ui/skeleton";
import { TableCell, TableRow } from "#/components/ui/table";
import { cn } from "#/lib/utils";

import { columnWidthValue } from "./column-resize";
import { resolveStickyCell, type StickyPlan } from "./sticky-columns";

export interface SkeletonColumn {
    id: string;
    align?: "start" | "end";
    /** The column's cells hold two lines (a name over its phone). */
    twoLines: boolean;
}

interface DataTableSkeletonRowsProps {
    columns: readonly SkeletonColumn[];
    /** How many rows the list is expected to hold: the body is exactly this tall from the first frame. */
    rowCount: number;
    rowHeight: number;
    rowHeightClass: string;
    cellClass: string;
    stickyPlan: StickyPlan;
}

/** Rows past the first screenful are one empty block of the same height: nobody sees them shimmer. */
const DRAWN_MAX = 20;

const WIDTHS = ["62%", "78%", "54%", "70%", "48%"];

/**
 * The loading body: real rows in the table's real columns (order, widths, pins, density), so each
 * bar sits where its value will and nothing moves when the data lands. Never a spinner.
 */
export function DataTableSkeletonRows({
    columns,
    rowCount,
    rowHeight,
    rowHeightClass,
    cellClass,
    stickyPlan,
}: DataTableSkeletonRowsProps) {
    const drawn = Math.min(rowCount, DRAWN_MAX);
    return (
        <>
            {Array.from({ length: drawn }, (_, row) => (
                // oxlint-disable-next-line react/no-array-index-key -- deterministic skeleton order
                <TableRow
                    key={row}
                    aria-hidden="true"
                    data-slot="data-grid-skeleton-row"
                    className={cn(rowHeightClass, "bg-card hover:bg-card")}
                >
                    {columns.map((column, index) => {
                        const width = columnWidthValue(column.id);
                        const sticky = resolveStickyCell(stickyPlan.get(column.id));
                        const style: CSSProperties = { ...sticky?.style, width, minWidth: width };
                        const control = column.id === "select" || column.id === "actions";
                        return (
                            <TableCell
                                key={column.id}
                                {...(sticky?.dataAttrs ?? {})}
                                className={cn(
                                    cellClass,
                                    "relative overflow-hidden",
                                    sticky?.className,
                                    column.id === "select" && "!px-2 min-w-12",
                                )}
                                style={style}
                            >
                                <div className={cn("flex flex-col gap-1.5", column.align === "end" && "items-end")}>
                                    {control ? (
                                        <Skeleton className={cn("size-4 rounded-sm", column.id === "actions" && "ms-auto")} />
                                    ) : (
                                        <Skeleton className="h-3" style={{ width: WIDTHS[(row + index * 2) % WIDTHS.length] }} />
                                    )}
                                    {!control && column.twoLines ? <Skeleton className="h-2.5 w-2/5" /> : null}
                                </div>
                            </TableCell>
                        );
                    })}
                </TableRow>
            ))}
            {rowCount > drawn ? (
                <TableRow aria-hidden="true" className="hover:bg-transparent">
                    <TableCell colSpan={columns.length} className="p-0" style={{ height: (rowCount - drawn) * rowHeight }} />
                </TableRow>
            ) : null}
        </>
    );
}

/** The same on a phone, where rows are cards. */
export function DataTableSkeletonCards({ count }: { count: number }) {
    return Array.from({ length: count }, (_, card) => (
        // oxlint-disable-next-line react/no-array-index-key -- deterministic skeleton order
        <div key={card} aria-hidden="true" className="flex flex-col gap-3 px-4 py-4">
            <div className="flex items-center justify-between gap-4">
                <Skeleton className="h-3.5" style={{ width: WIDTHS[card % WIDTHS.length] }} />
                <Skeleton className="h-3.5 w-16 shrink-0" />
            </div>
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
        </div>
    ));
}
