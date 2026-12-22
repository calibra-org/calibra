import { fillFrameClass, pageHeightEstimate, useStableHeight } from "@raayti/panel-kit";
import type { MouseEvent, ReactNode } from "react";

import {
    CELL_CLAMP_CLASS,
    CELL_TYPE_CLASS,
    DENSITY_CLASSES,
    type DataTableRowLines,
    ROW_HEIGHTS,
} from "#/components/ui/data-grid/types";
import {
    type DataTableSortable,
    SortableHeaderCell,
    SortableStackedRows,
    SortableTableBody,
} from "#/components/ui/sortable-table";
import { Spinner } from "#/components/ui/spinner";
import { TableHead, tableSortGlyphClass } from "#/components/ui/table";
import { ArrowDown, ArrowUp } from "#/icons";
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
    /**
     * `2` when the cell stacks a primary line over a muted second line (name + SKU, price + old
     * price, start + end date). One such column makes every row of the table the two-line height.
     */
    lines?: DataTableRowLines;
}

interface DataTableProps<T> {
    columns: Column<T>[];
    rows: T[];
    /** Stable row key — falls back to the array index if `getRowKey` isn't supplied. */
    getRowKey?: (row: T, index: number) => string | number;
    /**
     * What a settled empty table shows: an `<EmptyState size="page">` from `#/components/empty-state`
     * whose intent comes from `pickEmptyIntent` (filters → no results, good news → all clear, else
     * first use). It sits in the table card, which keeps filling the page (the message centred in it).
     */
    emptyState: ReactNode;
    /** The first load is still in flight: the card shows a spinner, never the empty state mid-flight. */
    isLoading?: boolean;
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
    /**
     * Opens the row's record (a dialog, sheet or page) when the row is clicked anywhere but on a
     * control of its own (a switch, a button, a link, the drag grip). Keep a visible edit action in
     * the row too, so keyboard users have a way in (`docs/detail-pages.md` §1.1).
     */
    onRowOpen?: (row: T) => void;
    /**
     * The order the rows arrive in (the API's default for the list), drawn as an arrow after that
     * column's label and mirrored to `aria-sort`. These tables have no sort controls, so the
     * header stays plain text: it says how the list is ordered, it is not a button.
     */
    sort?: { column: string; direction: "asc" | "desc" } | undefined;
}

/**
 * Clicks on these never open the row: they are controls of their own. A list cell's hover-card
 * trigger (`data-slot="chip-list"`) is a keyboard button, but a mouse click on it still opens the row.
 */
const ROW_CONTROL =
    'a, button, input, select, textarea, label, [role="switch"], [role="checkbox"], [role="button"]:not([data-slot="chip-list"]), [role="menuitem"], [data-sortable-handle], [data-no-row-open]';

/** A click that landed on a control inside the row, which must do its own thing instead of opening the row. */
export function isRowControlClick(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest(ROW_CONTROL) !== null;
}

/** Height of the header band (`h-10`; its rule is painted inside it): the page floor's estimate until a full page is measured. */
const HEADER_HEIGHT = 40;

/** The line count every row uses: two when any column stacks two lines (see `Column.lines`). */
function rowLinesOf<T>(columns: readonly Column<T>[]): DataTableRowLines {
    return columns.some((column) => column.lines === 2) ? 2 : 1;
}

/** Hidden until the row is hovered or focused; always shown on touch (`revealOnHover`). */
const REVEAL_CLASS =
    "opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-hover/row:duration-0 group-focus-within/row:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none";

/**
 * The fade a pinned cell casts over content scrolling beneath it. The pseudo-element inherits the
 * cell's own paint (colour and state layer) and a mask fades it out, so the fade is always exactly
 * the row's surface: card or hovered, light or dark. A fade drawn from a fixed token showed as a
 * white block beside the row actions on a hovered row.
 */
const PINNED_FADE =
    "before:pointer-events-none before:absolute before:inset-y-0 before:-start-4 before:w-4 before:bg-inherit before:[background-image:inherit] before:[mask-image:linear-gradient(to_left,black,transparent)] rtl:before:[mask-image:linear-gradient(to_right,black,transparent)]";

/**
 * Pinned header cell: keeps the header's band and rule (from `TableHead`), plus the fade. The fade
 * inherits the cell's images, so it takes their size too: the band's rule rides along, nothing else.
 */
const PINNED_HEAD = `sticky end-0 z-20 ${PINNED_FADE} before:[background-size:inherit] before:bg-no-repeat`;

/**
 * Pinned body cell: inherits the row's opaque fill AND its hover layer (an image, see the row), so
 * the hover-revealed actions sit on the same surface as the rest of the row in every state.
 */
const PINNED_CELL = `sticky end-0 z-10 bg-inherit [background-image:inherit] ${PINNED_FADE}`;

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
    isLoading = false,
    stackOnMobile = false,
    sortable,
    isRefetching = false,
    page,
    onRowOpen,
    sort,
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
                : pageHeightEstimate({
                      limit: page.limit,
                      rowHeight: ROW_HEIGHTS.cozy[rowLinesOf(columns)],
                      chrome: HEADER_HEIGHT,
                  }),
        hold: rows.length === 0,
    });

    return (
        <div ref={ref} data-slot="data-table-frame" className={cn("flex flex-col", fillFrameClass)}>
            {rows.length === 0 ? (
                /** On a fill page the empty card takes the room that is left and centres its message. */
                <div className="flex items-center justify-center rounded-lg border border-border bg-card fill-page:min-h-0 fill-page:flex-1">
                    {isLoading ? (
                        <div className="grid min-h-80 place-items-center" aria-busy="true">
                            <Spinner className="text-faint" />
                        </div>
                    ) : (
                        emptyState
                    )}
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
                    onRowOpen={onRowOpen}
                    sort={sort}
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
    onRowOpen,
    sort,
}: Pick<DataTableProps<T>, "columns" | "rows" | "getRowKey" | "sortable" | "onRowOpen" | "sort"> & {
    stackOnMobile: boolean;
    isRefetching: boolean;
}) {
    const rowKey = (row: T, index: number) => getRowKey?.(row, index) ?? index;
    const lines = rowLinesOf(columns);
    const renderCells = (row: T, index: number) =>
        columns.map((column) => (
            <td
                key={column.id}
                className={cn(
                    "px-3 py-1 align-middle first:ps-4 last:pe-4",
                    column.pinned === "end" && PINNED_CELL,
                    column.className,
                )}
            >
                {/**
                 * Clamped to the row's content box (36px, or 40px for two lines) so every row is
                 * exactly its height; long text truncates. The type scope centres two-line stacks.
                 */}
                <div
                    className={cn(
                        CELL_CLAMP_CLASS,
                        CELL_TYPE_CLASS,
                        DENSITY_CLASSES.cozy.clamp[lines],
                        column.revealOnHover && REVEAL_CLASS,
                    )}
                >
                    {column.cell(row, index)}
                </div>
            </td>
        ));
    /**
     * The row paints an opaque card fill and carries the translucent hover as a one-colour gradient
     * image, so pinned cells can inherit both (spec §4.6, the same as the data grid).
     */
    const rowClassName = cn(
        "group group/row border-border-subtle border-b bg-card transition-colors duration-150 last:border-b-0 hover:bg-[linear-gradient(hsl(var(--accent)),hsl(var(--accent)))] hover:duration-0",
        DENSITY_CLASSES.cozy.row[lines],
        onRowOpen !== undefined && "cursor-pointer",
    );
    const rowClick =
        onRowOpen === undefined
            ? undefined
            : (row: T) => (event: MouseEvent) => {
                  if (!isRowControlClick(event.target)) onRowOpen(row);
              };

    let stacked: ReactNode = null;
    if (stackOnMobile && sortable !== undefined) {
        stacked = (
            <SortableStackedRows
                rows={rows}
                getRowKey={rowKey}
                sortable={sortable}
                renderCard={(row, index) => <CardBody columns={columns} row={row} index={index} />}
                onRowClick={rowClick}
            />
        );
    } else if (stackOnMobile) {
        stacked = <StackedRows columns={columns} rows={rows} getRowKey={getRowKey} onRowOpen={onRowOpen} />;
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
                        <tr>
                            {sortable === undefined ? null : <SortableHeaderCell className="sticky top-0 z-[11] py-0" />}
                            {columns.map((column) => (
                                <TableHead
                                    key={column.id}
                                    className={cn(
                                        "sticky top-0 z-[11]",
                                        column.pinned === "end" && PINNED_HEAD,
                                        column.className,
                                    )}
                                    aria-sort={ariaSortOf(sort, column.id)}
                                >
                                    {sort?.column === column.id ? (
                                        <span className="inline-flex items-center gap-1.5 align-middle [th.text-end_&]:flex-row-reverse">
                                            {column.header}
                                            <SortGlyph direction={sort.direction} />
                                        </span>
                                    ) : (
                                        column.header
                                    )}
                                </TableHead>
                            ))}
                        </tr>
                    </thead>
                    {sortable === undefined ? (
                        <tbody>
                            {rows.map((row, index) => (
                                <tr key={rowKey(row, index)} className={rowClassName} onClick={rowClick?.(row)}>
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
                            onRowClick={rowClick}
                        />
                    )}
                </table>
            </div>
        </>
    );
}

/** Phone layout for `stackOnMobile`: one card per row with the title, label / value pairs, then the actions. */
function StackedRows<T>({
    columns,
    rows,
    getRowKey,
    onRowOpen,
}: Pick<DataTableProps<T>, "columns" | "rows" | "getRowKey" | "onRowOpen">) {
    return (
        <ul className="flex flex-col gap-3 sm:hidden">
            {rows.map((row, index) => (
                // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a pointer shortcut only: the card's own edit action (always shown on touch) stays the keyboard path in
                <li
                    key={getRowKey?.(row, index) ?? index}
                    data-slot="data-table-card"
                    className={cn(
                        "flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-ui",
                        onRowOpen !== undefined && "cursor-pointer",
                    )}
                    onClick={
                        onRowOpen === undefined
                            ? undefined
                            : (event) => {
                                  if (!isRowControlClick(event.target)) onRowOpen(row);
                              }
                    }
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

/** `aria-sort` for a header: the sorted column's direction, nothing on the others. */
function ariaSortOf(sort: DataTableProps<unknown>["sort"], column: string): "ascending" | "descending" | undefined {
    if (sort?.column !== column) return undefined;
    return sort.direction === "asc" ? "ascending" : "descending";
}

/** The arrow beside a sorted column's label, in high text (spec §4.6). These tables don't re-sort, so it never hides. */
function SortGlyph({ direction }: { direction: "asc" | "desc" }) {
    const Icon = direction === "asc" ? ArrowUp : ArrowDown;
    return <Icon data-sort-glyph={direction} className={tableSortGlyphClass(true)} aria-hidden="true" />;
}
