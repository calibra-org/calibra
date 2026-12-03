import type {
    Cell as CoreCell,
    Column as CoreColumn,
    ColumnDef as CoreColumnDef,
    Header as CoreHeader,
    Row as CoreRow,
    RowData,
    Table as CoreTable,
} from "@tanstack/react-table";
import type { ReactNode } from "react";

import type { Calendar, Granularity, Operator } from "#/components/ui/date-picker";

import type { DataGridFeatures } from "./features";

/**
 * Comfort levels for row + cell padding, persisted per table id in `localStorage` under
 * `admin.dataTable.<id>.density`. Defaults to `cozy` (44px, design-system spec §4.6).
 */
export type DataTableDensity = "compact" | "cozy" | "comfortable";

/** The density a table starts in until the operator picks another. */
export const DEFAULT_DENSITY: DataTableDensity = "cozy";

/**
 * How many text lines a table's tallest cell holds: `1` (a value, a pill, a switch) or `2` (a primary
 * line over a muted second line: name + SKU, price + old price, start + end date, count + bar). A
 * column declares `meta: { lines: 2 }` ({@link DataGridColumnMeta}); the table reads its visible
 * columns ({@link tableRowLines}) and every row takes that height, so rows in one table never differ.
 */
export type DataTableRowLines = 1 | 2;

/**
 * Row height in px per density and line count (spec §4.6). One line: `comfortable` 52 / `cozy` 44
 * (the default) / `compact` 36. A two-line table adds 12px at every density (64 / 56 / 48), so the
 * stacked lines get real padding instead of touching the row edges.
 */
export const ROW_HEIGHTS: Record<DataTableDensity, Record<DataTableRowLines, number>> = {
    comfortable: { 1: 52, 2: 64 },
    cozy: { 1: 44, 2: 56 },
    compact: { 1: 36, 2: 48 },
};

/**
 * Header height in px per density: the band follows the rows, 44 / 40 (the default) / 32, so a
 * compact table is compact to the top and a comfortable one does not start with a cramped band.
 */
export const HEAD_HEIGHTS: Record<DataTableDensity, number> = { comfortable: 44, cozy: 40, compact: 32 };

/**
 * Tailwind twins of {@link ROW_HEIGHTS}: the row height, the cell padding and the content clamp. A
 * one-line row clamps its content to 36px (28px at compact); a two-line row to 40px, which holds an
 * 18px primary line over a 16px meta line ({@link CELL_TYPE_CLASS}) with room to spare. Each row is
 * exactly its height whatever its cells hold.
 */
export const DENSITY_CLASSES: Record<
    DataTableDensity,
    { row: Record<DataTableRowLines, string>; head: string; cell: string; clamp: Record<DataTableRowLines, string> }
> = {
    comfortable: { row: { 1: "h-13", 2: "h-16" }, head: "h-11", cell: "px-3 py-2", clamp: { 1: "max-h-9", 2: "max-h-10" } },
    cozy: { row: { 1: "h-11", 2: "h-14" }, head: "h-10", cell: "px-3 py-1", clamp: { 1: "max-h-9", 2: "max-h-10" } },
    compact: { row: { 1: "h-9", 2: "h-12" }, head: "h-8", cell: "px-3 py-1", clamp: { 1: "max-h-7", 2: "max-h-10" } },
};

/** Column `meta` keys the grid reads. Columns may carry other keys; these are the ones with a meaning here. */
export interface DataGridColumnMeta {
    /** `2` when the cell stacks a primary line over a muted second line. Default `1`. */
    lines?: DataTableRowLines;
    /** Pin the column to an edge by default (joins that side's sticky cluster). */
    sticky?: "start" | "end";
    /**
     * `"end"` end-aligns the column's header and cells together (a figure column that should line its
     * digits up at the inline end); the header's sort glyph then sits before the label. Default start.
     */
    align?: "start" | "end";
    /** `false` keeps the column at its declared width (no resize handle, no fit / reset in its menu). */
    resizable?: boolean;
    headerClassName?: string;
    cellClassName?: string;
}

/**
 * The line count every row of a table uses: `2` when any visible column declares `meta.lines: 2`,
 * else `1`. Hiding the two-line column drops the table back to the shorter rows.
 */
export function tableRowLines(
    columns: readonly { id?: string; meta?: unknown }[],
    visibility: Readonly<Record<string, boolean>> = {},
): DataTableRowLines {
    for (const column of columns) {
        if (column.id !== undefined && visibility[column.id] === false) continue;
        if ((column.meta as DataGridColumnMeta | undefined)?.lines === 2) return 2;
    }
    return 1;
}

/**
 * The wrapper around every body cell's content, capped at its row's content box
 * ({@link DENSITY_CLASSES}`[density].clamp`) and clipped, so no column can grow its row. The clip
 * margin keeps focus rings and badges' shadows intact.
 */
export const CELL_CLAMP_CLASS = "overflow-clip [overflow-clip-margin:4px]";

/**
 * Cell type scope (spec §4.6, second line in a cell): inside a body cell `text-ui` runs on an 18px
 * line and `text-meta` on a 16px line in both locales, so a two-line stack is 34px and centres in its
 * row instead of overflowing the clamp. Inline controls (switches, pills, icon buttons) sit on the
 * line's middle rather than its baseline, so a lone switch centres on the same line as the text beside it.
 */
export const CELL_TYPE_CLASS =
    "[--text-ui--line-height:1.125rem] [--text-meta--line-height:1rem] leading-(--text-ui--line-height) [&>*]:align-middle";

/**
 * Sort direction the table emits to the server. `desc` is encoded as a leading hyphen in the
 * `?sort=` URL parameter (`?sort=-price` ⇒ price desc, `?sort=price` ⇒ asc) so a single key
 * round-trips both pieces of state.
 */
export type SortDirection = "asc" | "desc";

export interface SortState {
    id: string;
    direction: SortDirection;
    /**
     * The list's default order, shown because the URL names no sort. The header renders it like
     * any active sort but offers no "clear sort": clearing would land on the same order.
     */
    isDefault?: boolean;
}

/**
 * Definition for one entry in the toolbar's faceted filter row. The table is told *which* facets
 * exist; producing the option list (with counts) is the caller's job — pass them in via
 * `options`. Selected values are mirrored to the URL under `paramKey` as a comma-separated list.
 */
export interface FacetedFilterDef<TValue extends string = string> {
    /** Stable id; also the URL search-param key. */
    paramKey: string;
    /** Button label shown when nothing is selected. */
    label: string;
    /** When `true`, the popover allows multiple checkboxes — values are joined with `,`. */
    multiple?: boolean;
    /** Choices to render inside the popover. `count` is rendered as a trailing muted number. */
    options: { value: TValue; label: ReactNode; count?: number; icon?: ReactNode }[];
    /** Icon for the trigger button. Defaults to a PlusCircle. */
    icon?: ReactNode;
}

/**
 * Single-toggle filter (e.g. a `Favorites only` star). Behaves like a checkbox over a single
 * URL key — when on, `?<paramKey>=1`; when off, the key is removed.
 */
export interface ToggleFilterDef {
    paramKey: string;
    label: string;
    icon?: ReactNode;
}

/**
 * Configuration for a date filter facet — the date-picker counterpart to {@link FacetedFilterDef}.
 * Renders as a {@link DateFilterChip} in the toolbar; URL-syncs the picked value under
 * `paramKey` as a single unified `<op>:<value>` (or `within:<start>..<end>`) entry. The matching
 * API endpoint parses the same grammar — there is no parallel legacy shape.
 */
export interface DateFacetDef {
    paramKey: string;
    label: string;
    allowedOperators?: Operator[];
    allowedGranularities?: Granularity[];
    defaultGranularity?: Granularity;
    /** Override the auto-derived calendar (default: pick from active locale). */
    calendar?: Calendar | "auto";
}

/** Card renderer used when the table collapses to a stacked mobile list. */
export type CardRenderer<TData extends RowData> = (row: Row<TData>) => ReactNode;

/** Sub-row renderer (e.g. Quick Edit panel) used when a row is expanded. */
export type SubRowRenderer<TData extends RowData> = (row: Row<TData>) => ReactNode;

export interface BulkActionContext<TData extends RowData> {
    table: Table<TData>;
    selectedIds: ReadonlySet<string>;
    clearSelection: () => void;
}

export type BulkActionsRenderer<TData extends RowData> = (ctx: BulkActionContext<TData>) => ReactNode;

/**
 * Lightweight echo of the API pagination envelope — passed straight from the caller's query
 * result. Used to drive the footer (current page, total pages, total rows).
 */
export interface PaginationMeta {
    page: number;
    limit: number;
    total: number;
    lastPage: number;
}

/**
 * Feature-bound aliases of the react-table types.
 *
 * v9 added `TFeatures` as the FIRST generic of every table type, so upstream `ColumnDef<Product>`
 * became `ColumnDef<typeof features, Product>`. Binding the feature set once here keeps every call
 * site at its original arity — a column file writes `ColumnDef<Product>` exactly as before and only
 * changes which module it imports from. It also means a future feature change is a one-line edit
 * rather than a sweep across every grid.
 */
export type ColumnDef<TData extends RowData, TValue = unknown> = CoreColumnDef<DataGridFeatures, TData, TValue>;
export type Row<TData extends RowData> = CoreRow<DataGridFeatures, TData>;
export type Table<TData extends RowData> = CoreTable<DataGridFeatures, TData>;
export type Column<TData extends RowData, TValue = unknown> = CoreColumn<DataGridFeatures, TData, TValue>;
export type Cell<TData extends RowData, TValue = unknown> = CoreCell<DataGridFeatures, TData, TValue>;
export type Header<TData extends RowData, TValue = unknown> = CoreHeader<DataGridFeatures, TData, TValue>;
