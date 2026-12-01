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
 * Row height, cell padding and content clamp per density (spec §4.6): `comfortable` 52px, `cozy` 44px
 * (the default), `compact` 36px. Cozy and comfortable leave a 36px content box (one line, or a primary
 * line over a muted second line); compact a 28px one, so it holds one line only. Each row is exactly its
 * density's height whatever its cells hold.
 */
export const DENSITY_CLASSES: Record<DataTableDensity, { row: string; cell: string; clamp: string }> = {
    comfortable: { row: "h-13", cell: "px-3 py-2", clamp: "max-h-9" },
    cozy: { row: "h-11", cell: "px-3 py-1", clamp: "max-h-9" },
    compact: { row: "h-9", cell: "px-3 py-1", clamp: "max-h-7" },
};

/**
 * The wrapper around every body cell's content, capped at its density's content box
 * ({@link DENSITY_CLASSES}`[density].clamp`) and clipped, so no column can grow its row. The clip
 * margin keeps focus rings and badges' shadows intact.
 */
export const CELL_CLAMP_CLASS = "overflow-clip [overflow-clip-margin:4px]";

/**
 * Sort direction the table emits to the server. `desc` is encoded as a leading hyphen in the
 * `?sort=` URL parameter (`?sort=-price` ⇒ price desc, `?sort=price` ⇒ asc) so a single key
 * round-trips both pieces of state.
 */
export type SortDirection = "asc" | "desc";

export interface SortState {
    id: string;
    direction: SortDirection;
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
