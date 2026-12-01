import { fillFrameClass, pageHeightEstimate, useStableHeight } from "@raayti/panel-kit";
import type { ReactNode } from "react";

import {
    type DataTableSortable,
    SortableHeaderCell,
    SortableStackedRows,
    SortableTableBody,
} from "#/components/ui/sortable-table";
import { cn } from "#/lib/utils";

interface Column<T> {
    /** Stable id for the column — used as the React key on header + body cells. */
    id: string;
    /** Header content. Typically a translated string. */
    header: ReactNode;
    /** Cell renderer. Receives the row plus its zero-based index. */
    cell: (row: T, index: number) => ReactNode;
    /**
     * Tailwind classes applied to both header and body cells (e.g. `"w-32"`, `"text-end"`).
     * Merged via tailwind-merge so column-level utilities (`text-end`) correctly override the
     * defaults below (`text-start`) instead of fighting them on equal specificity.
     */
    className?: string;
    /**
     * Pin the column to the inline-end edge so it stays reachable while the table scrolls
     * horizontally (row actions). Content scrolling underneath fades out against the pinned cell.
     */
    pinned?: "end";
    /**
     * Role in the stacked-card layout `stackOnMobile` renders below `sm`: `"title"` heads the card,
     * `"actions"` forms its footer row, `"hidden"` is dropped. Default: a label / value row.
     */
    card?: "title" | "actions" | "hidden";
    /**
     * Row actions (edit / delete icons) that stay hidden until the row is hovered or holds focus
     * (spec §4.6), so a list doesn't repeat the same icons down every row. Touch screens always show
     * them, and keyboard focus reveals them, so they stay reachable.
     */
    revealOnHover?: boolean;
}

interface DataTableProps<T> {
    columns: Column<T>[];
    rows: T[];
    /** Stable row key — falls back to the array index if `getRowKey` isn't supplied. */
    getRowKey?: (row: T, index: number) => string | number;
    emptyState: ReactNode;
    /** Below `sm`, render each row as a stacked card (label / value pairs + action row) instead of a scrolling table. */
    stackOnMobile?: boolean;
    /**
     * Makes the rows drag-and-drop orderable (grip column, keyboard moves, whole-row preview) via
     * `<SortableList>`. Requires `getRowKey`. This is the only way an admin table sets an order —
     * never a numeric order column.
     */
    sortable?: DataTableSortable<T>;
    /**
     * The rows on screen belong to the previous view while the next one loads (`isPlaceholderData`).
     * Dims them and freezes the table's height until the new rows land, then eases to the new height.
     */
    isRefetching?: boolean;
    /**
     * The paginated envelope behind `rows`. While its total exceeds one page, the table reserves a
     * full page's height so the pager below stays put across pages; short lists stay compact.
     */
    page?: { total: number; limit: number } | undefined;
}

/** Height of one body row (`h-11`, the spec's cozy density) and of the header band (`h-8` + its hairline): the page floor's estimate until a full page is measured. */
const ROW_HEIGHT = 44;
const HEADER_HEIGHT = 33;

/** Hidden until the row is hovered or focused; always shown on touch (`revealOnHover`). */
const REVEAL_CLASS =
    "opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-hover/row:duration-0 group-focus-within/row:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none";

/**
 * Opaque header tint for a pinned header cell — the row's translucent `bg-muted/40` laid over the card surface.
 * Like the body cells, it fades header text scrolling beneath it: `before:` lays the card fade, `after:` the
 * row tint over it, so the fade's solid edge matches the pinned cell and a covered header reads as scrolled.
 */
const PINNED_HEAD =
    "sticky end-0 z-20 bg-card before:pointer-events-none before:absolute before:inset-y-0 before:-start-4 before:w-4 before:bg-linear-to-l before:from-card before:to-transparent rtl:before:bg-linear-to-r";

/** Pinned body cell: opaque card surface that picks up the row hover tint, plus a fade over content scrolling beneath it. */
const PINNED_CELL =
    "sticky end-0 z-10 bg-card group-hover:bg-linear-to-b group-hover:from-accent/60 group-hover:to-accent/60 before:pointer-events-none before:absolute before:inset-y-0 before:-start-4 before:w-4 before:bg-linear-to-l before:from-card before:to-transparent rtl:before:bg-linear-to-r";

/**
 * Lean generic table. Renders a single `<table>`; pagination, sorting, and selection are caller
 * concerns — pass a controlled `rows` array shaped for the current page. Add a thin wrapper for
 * row hover / click handling rather than baking it in here.
 */
export function DataTable<T>({
    columns,
    rows,
    getRowKey,
    emptyState,
    stackOnMobile = false,
    sortable,
    isRefetching = false,
    page,
}: DataTableProps<T>) {
    /**
     * Height-stable frame around the table and its empty state (see `useStableHeight`): a view
     * switch never moves what sits below, and an empty result keeps the height it replaced.
     */
    const { ref, generation } = useStableHeight<HTMLDivElement>({
        busy: isRefetching,
        page: page === undefined ? undefined : { rows: rows.length, limit: page.limit, total: page.total },
        minHeight:
            page === undefined
                ? undefined
                : pageHeightEstimate({ limit: page.limit, rowHeight: ROW_HEIGHT, chrome: HEADER_HEIGHT }),
        hold: rows.length === 0,
    });

    return (
        <div ref={ref} data-slot="data-table-frame" className={cn("flex flex-col", fillFrameClass)}>
            {rows.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-border bg-card px-6 py-10 text-center text-muted-foreground text-ui">
                    {emptyState}
                </div>
            ) : (
                <DataTableRows
                    key={generation}
                    columns={columns}
                    rows={rows}
                    getRowKey={getRowKey}
                    stackOnMobile={stackOnMobile}
                    sortable={sortable}
                    isRefetching={isRefetching}
                />
            )}
        </div>
    );
}

/** The table (and its stacked phone layout) for a non-empty page; remounted per settled view. */
function DataTableRows<T>({
    columns,
    rows,
    getRowKey,
    stackOnMobile,
    sortable,
    isRefetching,
}: Pick<DataTableProps<T>, "columns" | "rows" | "getRowKey" | "sortable"> & { stackOnMobile: boolean; isRefetching: boolean }) {
    const rowKey = (row: T, index: number) => getRowKey?.(row, index) ?? index;
    const renderCells = (row: T, index: number) =>
        columns.map((column) => (
            <td
                key={column.id}
                className={cn("px-3 py-1 first:ps-4 last:pe-4", column.pinned === "end" && PINNED_CELL, column.className)}
            >
                {/** Clamped to the 36px content box so every row is exactly `h-11`; long text truncates. */}
                <div className={cn("max-h-9 overflow-clip [overflow-clip-margin:4px]", column.revealOnHover && REVEAL_CLASS)}>
                    {column.cell(row, index)}
                </div>
            </td>
        ));
    const rowClassName =
        "group group/row h-11 border-border/70 border-b transition-colors duration-150 last:border-b-0 hover:bg-accent/60 hover:duration-0";

    let stacked: ReactNode = null;
    if (stackOnMobile && sortable !== undefined) {
        stacked = (
            <SortableStackedRows
                rows={rows}
                getRowKey={rowKey}
                sortable={sortable}
                renderCard={(row, index) => <CardBody columns={columns} row={row} index={index} />}
            />
        );
    } else if (stackOnMobile) {
        stacked = <StackedRows columns={columns} rows={rows} getRowKey={getRowKey} />;
    }

    return (
        <>
            {stacked}
            <div
                aria-busy={isRefetching || undefined}
                className={cn(
                    "relative overflow-x-auto rounded-lg border border-border bg-card transition-opacity duration-(--duration-regular) ease-out motion-reduce:transition-none",
                    /** Fill mode (`<FillPage>`): the card takes the frame's height and scrolls both ways under a sticky header. */
                    "custom-scrollbar fill-page:min-h-0 fill-page:flex-1 fill-page:overflow-auto",
                    stackOnMobile && "hidden sm:block",
                    isRefetching && "opacity-60 delay-150",
                )}
            >
                <table className="w-full text-ui">
                    <thead>
                        <tr className="border-border border-b text-meta text-muted-foreground">
                            {sortable === undefined ? null : (
                                <SortableHeaderCell className="sticky top-0 z-[11] h-8 bg-card py-0" />
                            )}
                            {columns.map((column) => (
                                <th
                                    key={column.id}
                                    className={cn(
                                        "sticky top-0 z-[11] h-8 whitespace-nowrap bg-card px-3 text-start font-medium first:ps-4 last:pe-4",
                                        column.pinned === "end" && PINNED_HEAD,
                                        column.className,
                                    )}
                                >
                                    {column.header}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    {sortable === undefined ? (
                        <tbody>
                            {rows.map((row, index) => (
                                <tr key={rowKey(row, index)} className={rowClassName}>
                                    {renderCells(row, index)}
                                </tr>
                            ))}
                        </tbody>
                    ) : (
                        <SortableTableBody
                            rows={rows}
                            getRowKey={rowKey}
                            sortable={sortable}
                            renderCells={renderCells}
                            rowClassName={rowClassName}
                        />
                    )}
                </table>
            </div>
        </>
    );
}

/** Phone layout for `stackOnMobile`: one card per row with the title, label / value pairs, then the actions. */
function StackedRows<T>({ columns, rows, getRowKey }: Pick<DataTableProps<T>, "columns" | "rows" | "getRowKey">) {
    return (
        <ul className="flex flex-col gap-3 sm:hidden">
            {rows.map((row, index) => (
                <li
                    key={getRowKey?.(row, index) ?? index}
                    className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-ui"
                >
                    <CardBody columns={columns} row={row} index={index} />
                </li>
            ))}
        </ul>
    );
}

/** One row as card content: title, label / value pairs, then the actions. */
function CardBody<T>({ columns, row, index }: { columns: Column<T>[]; row: T; index: number }) {
    const titles = columns.filter((column) => column.card === "title");
    const fields = columns.filter((column) => column.card === undefined);
    const actions = columns.filter((column) => column.card === "actions");
    return (
        <>
            {titles.map((column) => (
                <div key={column.id} className="min-w-0">
                    {column.cell(row, index)}
                </div>
            ))}
            {fields.length > 0 ? (
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2">
                    {fields.map((column) => (
                        <div key={column.id} className="contents">
                            <dt className="text-meta text-muted-foreground">{column.header}</dt>
                            <dd className="min-w-0 text-end">{column.cell(row, index)}</dd>
                        </div>
                    ))}
                </dl>
            ) : null}
            {actions.map((column) => (
                <div key={column.id} className="flex justify-end border-border border-t pt-2">
                    {column.cell(row, index)}
                </div>
            ))}
        </>
    );
}
