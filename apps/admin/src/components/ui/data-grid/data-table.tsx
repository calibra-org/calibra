"use client";

import { DndContext, useDraggable } from "@dnd-kit/core";
import { restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import {
    fillFrameClass,
    fillGrowClass,
    fillScrollClass,
    pageHeightEstimate,
    useFrozenWhileClosing,
    useStableHeight,
} from "@raayti/panel-kit";
import {
    type ColumnOrderState,
    type ColumnSizingState,
    type ExpandedState,
    flexRender,
    type RowData,
    type RowSelectionState,
    useTable,
    type ColumnVisibilityState,
} from "@tanstack/react-table";
import { defaultRangeExtractor, useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { useTranslations } from "next-intl";
import {
    type CSSProperties,
    type KeyboardEvent,
    memo,
    type PointerEvent as ReactPointerEvent,
    type ReactElement,
    type ReactNode,
    type RefObject,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";

import { type EmptyIllustrationName, type EmptyStateAction } from "#/components/empty-state";
import { Button } from "#/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { AlertTriangle, type LucideIcon } from "#/icons";
import { cn } from "#/lib/utils";

import { ColumnDragHandleProvider, type ColumnMenuActions, type ColumnMoveTarget } from "./column-drag-handle-context";
import { columnSizeVar, columnWidthValue, createFrameThrottle, type FrameThrottle, resolveDragWidth } from "./column-resize";
import { clampWidth, measureColumnContent, resolveKeyboardResize, type WidthBounds } from "./column-width";
import { BulkBarOpenContext } from "./data-table-bulk-bar";
import { DataTableEmpty, resolveGridEmpty } from "./data-table-empty";
import { DataTablePagination } from "./data-table-pagination";
import { DataTableSkeletonCards, DataTableSkeletonRows, type SkeletonColumn } from "./data-table-skeleton";
import type { FilterChip } from "./empty-filters";
import { useExpectedRows } from "./expected-rows";
import { dataGridFeatures } from "./features";
import { DataTableCard, isRowOpenClick } from "./row-open";
import { bodyRowPropsEqual, keepInRange } from "./row-window";
import {
    buildStickyPlan,
    DEFAULT_STICKY_CONFIG,
    type PlannableColumn,
    resolveStickyCell,
    resolveStickyHeader,
    type StickyConfig,
    type StickyPlan,
} from "./sticky-columns";
import { fitPinning, pinColumn, type PinSide, pinSideOf, resolveColumnOrder } from "./table-layout";
import {
    type BulkActionsRenderer,
    type CardRenderer,
    type DataGridColumnMeta,
    type DataTableDensity,
    CELL_CLAMP_CLASS,
    CELL_TYPE_CLASS,
    DENSITY_CLASSES,
    HEAD_HEIGHTS,
    type PaginationMeta,
    ROW_HEIGHTS,
    type SortState,
    type SubRowRenderer,
    tableRowLines,
} from "./types";
import type { Cell, ColumnDef, Header, Row, Table as TableInstance } from "./types";
import { useColumnReorder } from "./use-column-reorder";

/** Column drags travel along the row only. Module-level so the DndContext props keep their identity. */
const COLUMN_DRAG_MODIFIERS = [restrictToHorizontalAxis];

/**
 * The drop line is anchored to the physical left edge on purpose: the column motion measures in
 * physical `getBoundingClientRect()` pixels and places the line with `translateX`, which is what
 * keeps the arithmetic identical under RTL. A logical `start-0` would flip the anchor and break it.
 */
const DROP_INDICATOR_STYLE: CSSProperties = { left: 0 };

/**
 * Sticky-column wiring lives in `./sticky-columns.ts`. The data-table builds a plan once per
 * render from the visible columns + the `stickyColumns` prop, then asks the helpers for
 * per-cell className + style + data-attrs. RTL flipping is automatic because the plan speaks
 * `inset-inline-{start,end}` logical properties.
 */

/**
 * Watches a scroll container's `scrollLeft` (or its RTL equivalent) and publishes whether content
 * is hidden behind each inline edge as `data-x-scroll-start` / `data-x-scroll-end` attributes,
 * which the pinned edge cells' shadows read (see `./sticky-columns.ts`). Browsers disagree on
 * what `scrollLeft` means under `dir="rtl"` — Firefox / WebKit use negative values, Chromium uses
 * positive starting from 0 at the start edge. We normalize by reading `Math.abs(scrollLeft)` and comparing against
 * `scrollWidth - clientWidth`.
 *
 * Vertical scrolling is the hot path, so a scroll frame that moved neither `scrollLeft` nor the
 * viewport width returns before reading `scrollWidth`, and nothing is written unless it changed —
 * newly windowed rows pick their shadow up from the container attributes with no JS at all.
 * `contentRef` is observed too, so a column resize or visibility change re-evaluates the edges.
 */
function useStickyEdgeShadows(scrollRef: RefObject<HTMLDivElement | null>, contentRef: RefObject<HTMLElement | null>) {
    useEffect(() => {
        const el = scrollRef.current;
        if (el === null) return;
        let frame = 0;
        let force = true;
        let lastOffset = Number.NaN;
        let lastWidth = Number.NaN;
        let lastHeight = Number.NaN;
        let lastStart: boolean | undefined;
        let lastEnd: boolean | undefined;
        const update = () => {
            frame = 0;
            const offset = Math.abs(el.scrollLeft);
            const clientWidth = el.clientWidth;
            if (!force && offset === lastOffset && clientWidth === lastWidth && el.clientHeight === lastHeight) return;
            force = false;
            const maxScroll = el.scrollWidth - clientWidth;
            const hasStart = offset > 1;
            const hasEnd = maxScroll - offset > 1;
            if (hasStart !== lastStart) {
                el.toggleAttribute("data-x-scroll-start", hasStart);
                lastStart = hasStart;
            }
            if (hasEnd !== lastEnd) {
                el.toggleAttribute("data-x-scroll-end", hasEnd);
                lastEnd = hasEnd;
            }
            /**
             * Viewport-width CSS var consumed by {@link VIEWPORT_CELL_CONTENT_CLASS}. "Viewport-wide"
             * cells (Quick Edit sub-row, empty state, error banner, skeleton) live inside a
             * `<td colSpan={all}>` that stretches across the full scrollable table. The inner
             * wrapper uses this var as its explicit `width` + `position: sticky` to stay pinned
             * inside the visible viewport regardless of horizontal scroll — so Quick Edit's
             * buttons never fall off-screen behind the scroll band.
             */
            if (clientWidth !== lastWidth) el.style.setProperty("--dt-viewport-width", `${clientWidth}px`);
            /**
             * Viewport height, read by the empty state so it can fill the room under the header and
             * centre itself there (a fill-height list would otherwise show it hugging the top).
             */
            if (el.clientHeight !== lastHeight) {
                el.style.setProperty("--dt-viewport-height", `${el.clientHeight}px`);
                lastHeight = el.clientHeight;
            }
            lastOffset = offset;
            lastWidth = clientWidth;
        };
        const schedule = () => {
            if (frame !== 0) return;
            frame = requestAnimationFrame(update);
        };
        const scheduleForced = () => {
            force = true;
            schedule();
        };
        update();
        el.addEventListener("scroll", schedule, { passive: true });
        const observer = new ResizeObserver(scheduleForced);
        observer.observe(el);
        if (contentRef.current !== null) observer.observe(contentRef.current);
        return () => {
            el.removeEventListener("scroll", schedule);
            observer.disconnect();
            if (frame !== 0) cancelAnimationFrame(frame);
        };
    }, [scrollRef, contentRef]);
}

/** Below Tailwind's `md` breakpoint — where the stacked card list replaces the table. */
const MOBILE_QUERY = "(max-width: 767px)";

function subscribeMobile(onChange: () => void) {
    const query = window.matchMedia(MOBILE_QUERY);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

/**
 * Whether the viewport is below `md`. The server (and hydration) assume desktop, so the card list
 * mounts only once the client knows it is on a phone — on desktop it is never rendered at all,
 * where it used to be rendered and reconciled for every row on every grid render, then hidden.
 */
function useIsMobileViewport(): boolean {
    return useSyncExternalStore(
        subscribeMobile,
        () => window.matchMedia(MOBILE_QUERY).matches,
        () => false,
    );
}

/**
 * Inner-cell wrapper for "viewport-wide" content (Quick Edit sub-row, empty state, error
 * banner, loading skeleton). The cell itself spans every column via `colSpan`, so its width is
 * the full scrollable table width. This inner wrapper pins to the inline-start edge of the
 * scroll container via `position: sticky` and reads `--dt-viewport-width` (written by
 * {@link useStickyEdgeShadows}) so the rendered content stays exactly the size of the visible
 * viewport — no horizontal scroll required to reach the buttons inside.
 *
 * `width` is applied as an inline style (not a Tailwind arbitrary-value class) so the comma in
 * the `var()` fallback doesn't trip up Tailwind's class-extractor. RTL flips for free because
 * `start-0` maps to `inset-inline-start: 0`.
 */
const VIEWPORT_CELL_CONTENT_CLASS = "sticky start-0";
const VIEWPORT_CELL_CONTENT_STYLE: CSSProperties = { width: "var(--dt-viewport-width, 100%)" };

export interface DataTableProps<TData extends RowData> {
    data: TData[];
    columns: ColumnDef<TData, unknown>[];
    /** Tracks state of the in-page selection. Resolved by id, not array index. */
    getRowId: (row: TData) => string;
    meta: PaginationMeta;
    limitOptions: readonly number[];

    /** Pagination handlers — server-driven. */
    onPageChange: (page: number) => void;
    onLimitChange: (limit: number) => void;

    /**
     * Active sort state and setter. Kept on the props surface so the toolbar and consumer code
     * can serialize them through the same hook; the table itself doesn't consume them — column
     * headers are wired with the same state via {@link DataTableColumnHeader}.
     */
    sort?: SortState | undefined;
    onSortChange?: (next: SortState | undefined) => void;

    /** Selection state — owned outside the table for cross-page persistence. */
    selectedIds: ReadonlySet<string>;
    onSelectedIdsChange: (next: ReadonlySet<string>) => void;

    /** Column visibility map. Undefined keys = visible. */
    columnVisibility: Record<string, boolean>;
    onColumnVisibilityChange: (next: Record<string, boolean>) => void;

    /**
     * Persisted column order (any subset of ids; reconciled against the live columns on every
     * render). Empty array means "follow column definition order". Wire to {@link useColumnState}.
     */
    columnOrder?: string[];
    onColumnOrderChange?: (next: string[]) => void;

    /**
     * Persisted per-column widths (`{ [columnId]: px }`). When omitted the table keeps resize
     * state in memory only (still draggable, just not persisted across reloads). Wire it to
     * {@link useColumnState}'s `columnSizing` to persist.
     */
    columnSizing?: Record<string, number>;
    onColumnSizingChange?: (next: Record<string, number>) => void;

    density: DataTableDensity;

    /** Loading + error states from the consumer's query. */
    isLoading?: boolean;
    isError?: boolean;
    onRetry?: () => void;

    /** Toolbar rendered above the body. Pass a {@link DataTableToolbar} or a custom node. */
    toolbar?: ReactNode;
    /** Bulk-action bar rendered when ≥1 row is selected. */
    bulkActions?: BulkActionsRenderer<TData>;

    /**
     * Suppress the bottom pagination strip. Use for inline editor surfaces that are constrained
     * to a single product / parent (e.g. a product's sellable versions) where a "1-N of N"
     * footer just consumes vertical space without ever advancing the page.
     */
    hidePagination?: boolean;

    /** Inline sub-row, e.g. the Quick Edit panel. Single-row expansion is enforced. */
    renderSubComponent?: SubRowRenderer<TData>;
    /**
     * Controlled expanded row id (single-row expansion). Pass `undefined` to collapse. Without a
     * {@link renderSubComponent} the row stays a normal row and is marked as the open one
     * (`bg-selected`, `aria-current`): the products list opens its quick edit in a sheet this way,
     * and `e` still toggles it.
     */
    expandedRowId?: string;
    /** Setter for the controlled expanded row id. Called with `undefined` when the row collapses. */
    onExpandedRowIdChange?: (rowId: string | undefined) => void;

    /**
     * Optional per-row render override. When the function returns a non-`undefined` node, the
     * row's regular cells are replaced by a single colspan cell hosting that node. Keyed
     * independently of the single-row Quick Edit expansion so the two can coexist (e.g. Gmail-
     * style "row was just trashed — Undo?" strips for any number of rows simultaneously).
     */
    renderRowOverride?: (row: Row<TData>) => ReactNode | undefined;

    /**
     * Optional renderer for the stacked mobile layout. When omitted, the table is shown on all sizes.
     * It only draws: the grid makes the whole card open the record (`onCardOpen`, else `onRowOpen`).
     */
    renderCard?: CardRenderer<TData>;

    /** What a tap on a phone card opens, when it is not what `onRowOpen` opens (orders: the preview sheet). */
    onCardOpen?: (row: TData) => void;

    /** Labels rendered by the embedded pagination/empty/error pieces. */
    labels: {
        empty: { title: ReactNode; description?: ReactNode };
        filtered: { title: ReactNode; description?: ReactNode };
        clearFiltersLabel?: string;
        errorTitle: ReactNode;
        errorRetry: string;
        pagination: {
            rowsPerPage: string;
            showing: (from: number, to: number, total: number) => string;
            selectedOf: (selected: number, total: number) => string;
            first: string;
            previous: string;
            next: string;
            last: string;
            pageOf: (page: number, lastPage: number) => string;
        };
    };

    /** Locale-aware number formatter (Persian digits in `fa`). */
    formatNumber: (value: number) => string;

    /** Optional helper rendered when filters yielded no rows; called by the empty state's secondary button. */
    onClearFilters?: () => void;
    hasActiveFilters?: boolean;

    /**
     * The filters behind an empty result, named in the empty state as removable chips so the
     * operator sees *why* nothing matched and can drop just the one that over-narrowed it. Build
     * them with `buildFilterChips` from `./empty-filters`.
     */
    activeFilterChips?: FilterChip[];

    /** Primary call to action of the never-had-data empty state (e.g. "Add product"). */
    emptyAction?: EmptyStateAction;
    /** Second, quieter call to action of the never-had-data empty state (e.g. "Create recommended pages"). */
    emptySecondaryAction?: EmptyStateAction;
    /** The domain drawing of the empty state (`#/components/empty-state`); `generic` when omitted. */
    emptyIllustration?: EmptyIllustrationName;
    /**
     * Zero rows without filters is good news here (a review queue with nothing waiting): the empty
     * state reassures instead of inviting a create. Filters still win (see `pickEmptyIntent`).
     */
    emptyAllClear?: boolean;
    /** `card` for a grid that is one section of a detail page; `page` (default) for a list page. */
    emptySize?: "page" | "card";

    /**
     * A new view is loading over the rows already on screen (the query keeps the previous page as
     * placeholder data). The rows dim after a beat and a slim bar runs under the headings, instead
     * of swapping to skeletons — nothing reflows. `isLoading` stays the cold-load skeleton.
     */
    isRefetching?: boolean;

    /**
     * Identity of the current view (filters + sort + page). When it changes the body scrolls back
     * to the top, so a new page or filter never opens scrolled halfway down the previous one.
     */
    viewKey?: string;

    /** Keyboard nav: `j`/`k` step through rows, `x` toggles selection, `e` opens sub-row, `Enter` opens detail. */
    onRowOpen?: (row: TData) => void;

    /**
     * Extra single-key shortcuts that act on the focused row, keyed by `KeyboardEvent.key` (e.g.
     * `{ d: duplicate, q: quickEdit }`). Checked after the built-in `j`/`k`/`x`/`e`/`Enter`
     * bindings and ignored while a modifier other than Shift is held.
     */
    rowShortcuts?: Record<string, (row: TData) => void>;

    /**
     * Sticky-column plan. See `./sticky-columns.ts` for the full design. Columns listed in
     * `start` pin to the inline-start edge in their declared order; `end` pins to the inline-end
     * edge. Only the edge column of each cluster draws the scroll shadow — interior pinned
     * columns sit flat behind it.
     *
     * Falls back to `{ start: ["select", "favorite"], end: ["actions"] }` when omitted so
     * existing consumers keep working without touching every call site.
     */
    stickyColumns?: StickyConfig;

    /**
     * Called when the operator pins or unpins a column (header menu / view menu). Pass
     * {@link useColumnState}'s `setColumnPinning` and its `columnPinning` as `stickyColumns` to
     * persist the choice; omit it and pinning stays fixed to `stickyColumns`.
     */
    onColumnPinningChange?: (next: Required<StickyConfig>) => void;

    /**
     * Accessible name of the table, rendered as a visually hidden `<caption>` (usually the page
     * title, e.g. "Products"). Screen readers announce it when entering the table.
     */
    caption?: string;
}

/**
 * Generic data table built on TanStack Table v8. Pagination, sort, and filtering are server
 * driven — the consumer hands in a controlled slice of data and the table renders it. Selection
 * is tracked by row id externally so it survives pagination.
 *
 * Keyboard navigation is intentional: `j`/`k` step focus through rows, `x` toggles selection,
 * `e` opens the sub-row when {@link renderSubComponent} is provided, `Enter` calls
 * {@link onRowOpen}. We don't flip these keys under RTL — bindings stay reading-order agnostic.
 */
export function DataTable<TData extends RowData>({
    data,
    columns,
    getRowId,
    meta,
    limitOptions,
    onPageChange,
    onLimitChange,
    sort,
    onSortChange: _onSortChange,
    stickyColumns,
    selectedIds,
    onSelectedIdsChange,
    columnVisibility,
    onColumnVisibilityChange,
    columnOrder,
    onColumnOrderChange,
    columnSizing,
    onColumnSizingChange,
    density,
    isLoading = false,
    isRefetching = false,
    viewKey,
    activeFilterChips,
    emptyAction,
    emptySecondaryAction,
    emptyIllustration = "generic",
    emptyAllClear = false,
    emptySize = "page",
    isError = false,
    onRetry,
    toolbar,
    bulkActions,
    hidePagination = false,
    renderSubComponent,
    expandedRowId,
    onExpandedRowIdChange,
    renderRowOverride,
    renderCard,
    onCardOpen,
    labels,
    formatNumber,
    onClearFilters,
    hasActiveFilters,
    onRowOpen,
    rowShortcuts,
    caption,
    onColumnPinningChange,
}: DataTableProps<TData>) {
    const t = useTranslations("DataGrid");
    const isMobile = useIsMobileViewport();
    /**
     * Single-row expansion driven by the controlled `expandedRowId` prop when provided. Falls
     * back to local state for callers that don't need to drive expansion from the outside.
     */
    const [internalExpanded, setInternalExpanded] = useState<ExpandedState>({});
    const expanded: ExpandedState = expandedRowId !== undefined ? { [expandedRowId]: true } : internalExpanded;
    /** Single-row expansion only ever writes a record; `true` ("expand all") is never set here. */
    const expandedIds: Record<string, boolean> = typeof expanded === "object" ? expanded : {};
    const setExpanded = (updater: ExpandedState | ((prev: ExpandedState) => ExpandedState)) => {
        const next = typeof updater === "function" ? updater(expanded) : updater;
        if (onExpandedRowIdChange !== undefined) {
            const keys = Object.keys(next as Record<string, boolean>).filter(
                (id) => (next as Record<string, boolean>)[id] === true,
            );
            onExpandedRowIdChange(keys[0]);
        } else {
            setInternalExpanded(next);
        }
    };

    /**
     * Column widths. Controlled + persisted when the caller passes `columnSizing`; otherwise the
     * table keeps them in memory so resizing still works (just not across reloads).
     */
    const [internalSizing, setInternalSizing] = useState<ColumnSizingState>({});
    const sizingState: ColumnSizingState = columnSizing ?? internalSizing;
    const applySizing = useCallback(
        (next: ColumnSizingState) => {
            if (onColumnSizingChange !== undefined) onColumnSizingChange(next);
            else setInternalSizing(next);
        },
        [onColumnSizingChange],
    );

    /**
     * Resize maths invert under RTL (drag-start grows the column toward the inline-start edge).
     * The locale sets `dir` on `<html>` and a locale switch is a full navigation, so reading it
     * once at mount is correct. SSR has no `document` → defaults to ltr (no DOM output depends on
     * this, so there's no hydration mismatch).
     */
    const resizeDirection: "ltr" | "rtl" =
        typeof document !== "undefined" && document.documentElement.dir === "rtl" ? "rtl" : "ltr";

    /** Mirror selection state into the shape TanStack Table expects so flexRender access works. */
    const rowSelection = useMemo<RowSelectionState>(() => {
        const out: RowSelectionState = {};
        for (const id of selectedIds) out[id] = true;
        return out;
    }, [selectedIds]);

    const visibilityState = useMemo<ColumnVisibilityState>(() => {
        const out: ColumnVisibilityState = {};
        for (const [id, visible] of Object.entries(columnVisibility)) out[id] = visible;
        return out;
    }, [columnVisibility]);

    /**
     * Pinning: the operator's saved pins when the page wires `columnPinning` through
     * {@link useColumnState}, else the page's `stickyColumns`, else select/favorite + actions.
     * Columns flagged `meta.sticky` join their side's cluster. Everything is fitted to the live
     * column set, so a stale saved id can never strand a cluster.
     */
    const allColumnIds = useMemo(
        () => columns.map((column) => column.id).filter((id): id is string => typeof id === "string"),
        [columns],
    );
    const requestedPins = stickyColumns ?? DEFAULT_STICKY_CONFIG;
    const resolvedStickyConfig = useMemo<Required<StickyConfig>>(() => {
        const metaSide = (side: "start" | "end") =>
            columns
                .filter((def) => (def.meta as { sticky?: "start" | "end" } | undefined)?.sticky === side)
                .map((def) => def.id)
                .filter((id): id is string => typeof id === "string");
        return fitPinning(allColumnIds, {
            start: [...(requestedPins.start ?? []), ...metaSide("start")],
            end: [...(requestedPins.end ?? []), ...metaSide("end")],
        });
    }, [allColumnIds, columns, requestedPins.start, requestedPins.end]);
    const PINNED_START_IDS = useMemo(() => new Set(resolvedStickyConfig.start), [resolvedStickyConfig.start]);
    const PINNED_END_IDS = useMemo(() => new Set(resolvedStickyConfig.end), [resolvedStickyConfig.end]);

    /**
     * Display order: start pins, then the saved order fitted to the live columns (unknown ids drop,
     * new columns slot in after the column they follow in the definition), then end pins.
     */
    const effectiveColumnOrder = useMemo<ColumnOrderState>(
        () => resolveColumnOrder(allColumnIds, columnOrder ?? [], resolvedStickyConfig),
        [allColumnIds, columnOrder, resolvedStickyConfig],
    );

    const table = useTable({
        features: dataGridFeatures,
        data,
        columns,
        getRowId,
        state: {
            rowSelection,
            columnVisibility: visibilityState,
            columnOrder: effectiveColumnOrder,
            columnSizing: sizingState,
            expanded,
        },
        enableRowSelection: true,
        /** Floor/ceiling + a reasonable default so unsized columns don't collapse or sprawl. */
        defaultColumn: { minSize: DEFAULT_MIN_WIDTH, size: DEFAULT_WIDTH, maxSize: DEFAULT_MAX_WIDTH },
        onColumnSizingChange: (updater) => {
            const next = typeof updater === "function" ? updater(sizingState) : updater;
            applySizing(next);
        },
        manualPagination: true,
        manualSorting: true,
        manualFiltering: true,
        pageCount: meta.lastPage,
        onRowSelectionChange: (updater) => {
            const next = typeof updater === "function" ? updater(rowSelection) : updater;
            const ids = new Set<string>(selectedIds);
            const visibleIds = new Set(data.map((row) => getRowId(row)));
            for (const id of visibleIds) {
                if (next[id] === true) ids.add(id);
                else ids.delete(id);
            }
            onSelectedIdsChange(ids);
        },
        onColumnVisibilityChange: (updater) => {
            const next = typeof updater === "function" ? updater(visibilityState) : updater;
            onColumnVisibilityChange(next as Record<string, boolean>);
        },
        onColumnOrderChange: (updater) => {
            if (onColumnOrderChange === undefined) return;
            onColumnOrderChange(typeof updater === "function" ? updater(effectiveColumnOrder) : updater);
        },
        onExpandedChange: setExpanded,
        /**
         * An expansion owned by the caller (the row a URL sheet has open) must not be reset when the
         * rows change: TanStack's auto-reset would report "nothing expanded" as the first page loads,
         * and the caller would close a sheet a deep link or Back just restored.
         */
        autoResetExpanded: onExpandedRowIdChange === undefined,
        getRowCanExpand: () => renderSubComponent !== undefined,
    });

    /**
     * The columns a drag or `Alt+Shift+arrow` can move: visible and unpinned, in display order.
     * Pinned clusters stay put — moving a column into or out of a cluster is a pin, not a move.
     */
    const movableIds = useMemo(
        () =>
            effectiveColumnOrder.filter(
                (id) => !PINNED_START_IDS.has(id) && !PINNED_END_IDS.has(id) && visibilityState[id] !== false,
            ),
        [effectiveColumnOrder, PINNED_START_IDS, PINNED_END_IDS, visibilityState],
    );

    const scrollRef = useRef<HTMLDivElement>(null);
    const {
        grid: gridId,
        styleRef: motionStyleRef,
        wrapperRef: motionWrapperRef,
        indicatorRef: dropIndicatorRef,
        announcement: reorderAnnouncement,
        onHeaderKeyDown,
        canMoveTo,
        moveTo,
        animateNextCommit,
        dndProps: columnDndProps,
    } = useColumnReorder({
        order: effectiveColumnOrder,
        movable: movableIds,
        onOrderChange: onColumnOrderChange,
        scrollRef,
    });
    const canReorder = onColumnOrderChange !== undefined && movableIds.length > 1;

    /**
     * Width + pin actions the header menu and the keyboard-resizable separator call. Read through
     * a ref so the object handed to every header keeps one identity across renders.
     */
    const latestGrid = useRef({ sizingState, applySizing, resolvedStickyConfig, onColumnPinningChange, table });
    useLayoutEffect(() => {
        latestGrid.current = { sizingState, applySizing, resolvedStickyConfig, onColumnPinningChange, table };
    });
    const gridActions = useMemo<GridColumnActions>(() => {
        const boundsOf = (id: string) => {
            const def = latestGrid.current.table.getColumn(id)?.columnDef;
            return { min: def?.minSize ?? DEFAULT_MIN_WIDTH, max: def?.maxSize ?? DEFAULT_MAX_WIDTH };
        };
        const setWidth = (id: string, width: number) => {
            const { sizingState: widths, applySizing: apply } = latestGrid.current;
            apply({ ...widths, [id]: clampWidth(width, boundsOf(id)) });
        };
        return {
            canMoveTo,
            moveTo,
            boundsOf,
            setWidth,
            widthOf: (id) => {
                const { sizingState: widths, table: grid } = latestGrid.current;
                return widths[id] ?? grid.getColumn(id)?.getSize() ?? 0;
            },
            totalWidth: () => latestGrid.current.table.getTotalSize(),
            autoFit: (id) => {
                const root = motionWrapperRef.current;
                if (root !== null) setWidth(id, measureColumnContent(root, id));
            },
            resetWidth: (id) => {
                const { sizingState: widths, applySizing: apply } = latestGrid.current;
                const { [id]: _dropped, ...rest } = widths;
                apply(rest);
            },
            canPin: () => latestGrid.current.onColumnPinningChange !== undefined,
            pinSideOf: (id) => pinSideOf(latestGrid.current.resolvedStickyConfig, id),
            pin: (id, side) => {
                const { onColumnPinningChange: change, resolvedStickyConfig: pins } = latestGrid.current;
                if (change === undefined) return;
                animateNextCommit(id);
                change(pinColumn(pins, id, side));
            },
        };
    }, [canMoveTo, moveTo, animateNextCommit, motionWrapperRef]);

    /**
     * Resolves the sticky plan for the currently-visible columns in their currently-ordered
     * position. Recomputes on column order/visibility changes so adding a new pinned column
     * shifts subsequent offsets without a remount. Offsets render from the width variables (see
     * `stickyInset`), so a resize leaves the plan — and every row's props — untouched.
     */
    const stickyPlan = useMemo<StickyPlan>(() => {
        const visible = effectiveColumnOrder
            .filter((id) => visibilityState[id] !== false)
            .map<PlannableColumn>((id) => {
                const def = columns.find((c) => c.id === id);
                /** `meta.sticky` is already folded into the resolved pins, so no `metaSticky` here. */
                return { id, size: def?.size };
            });
        return buildStickyPlan(visible, resolvedStickyConfig);
    }, [effectiveColumnOrder, visibilityState, columns, resolvedStickyConfig]);

    const visibleRows = table.getRowModel().rows;
    /**
     * Every row takes one height: the density's, for one line or two. A visible column flagged
     * `meta.lines: 2` (a name over its SKU, a price over the old price) makes the whole table two-line.
     */
    const rowLines = useMemo(() => tableRowLines(columns, visibilityState), [columns, visibilityState]);
    const rowHeight = ROW_HEIGHTS[density][rowLines];
    const cellClass = DENSITY_CLASSES[density].cell;
    const headClass = DENSITY_CLASSES[density].head;
    const rowHeightClass = DENSITY_CLASSES[density].row[rowLines];

    /**
     * Column widths are published as CSS custom properties on the `<table>` element rather than
     * re-written onto every `<td>` per render. Cells read `var(--col-<id>-size)`, so their inline
     * style string is constant. Keyed on the widths and the column set (not the `table` wrapper,
     * which is a new object every render). A resize drag never goes through here: it paints in
     * the DOM and commits once (see `DraggableHeader`).
     */
    const columnSizeVars = useMemo<Record<string, number>>(() => {
        const vars: Record<string, number> = {};
        for (const def of columns) {
            if (typeof def.id !== "string") continue;
            const min = def.minSize ?? DEFAULT_MIN_WIDTH;
            const max = def.maxSize ?? DEFAULT_MAX_WIDTH;
            vars[columnSizeVar(def.id)] = sizingState[def.id] ?? Math.min(Math.max(def.size ?? DEFAULT_WIDTH, min), max);
        }
        return vars;
    }, [columns, sizingState]);

    /**
     * Long pages render windowed — including while a Quick Edit or a row override is open: every
     * windowed row is measured with a `ResizeObserver`, so a form or undo strip that grows as the
     * operator works re-measures in place, and the open row is kept mounted when scrolled away.
     */
    const virtualize = visibleRows.length > VIRTUALIZE_MIN_ROWS;
    const expandedIndex = renderSubComponent === undefined ? -1 : visibleRows.findIndex((row) => expandedIds[row.id] === true);
    /**
     * Rows render through a memo boundary (see {@link DataTableBodyRow}); `onRowOpen` is read
     * through a ref so a page passing an inline handler doesn't re-render every row.
     */
    const latestRowOpen = useRef(onRowOpen);
    useLayoutEffect(() => {
        latestRowOpen.current = onRowOpen;
    });
    const openRow = useCallback((row: TData) => latestRowOpen.current?.(row), []);
    const rowOpen = onRowOpen === undefined ? undefined : openRow;
    const cardOpen = onCardOpen ?? onRowOpen;
    const virtualizerRef = useRef<Virtualizer<HTMLDivElement, Element> | null>(null);
    const onVirtualizer = useCallback((next: Virtualizer<HTMLDivElement, Element> | null) => {
        virtualizerRef.current = next;
    }, []);
    const headerRef = useRef<HTMLTableSectionElement>(null);
    const [headerHeight, setHeaderHeight] = useState(0);
    useLayoutEffect(() => {
        const el = headerRef.current;
        if (el === null) return;
        const update = () => setHeaderHeight(el.offsetHeight);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const lastFocusedIndex = useRef<number>(0);
    useStickyEdgeShadows(scrollRef, motionWrapperRef);

    /** A new view starts at the top (see `viewKey`). The first render isn't a change. */
    const previousViewKey = useRef(viewKey);
    useEffect(() => {
        if (previousViewKey.current === viewKey) return;
        previousViewKey.current = viewKey;
        const el = scrollRef.current;
        if (el !== null) el.scrollTop = 0;
    }, [viewKey]);

    /** The loading state takes the size the list had last time, so the data lands in place. */
    const settled = !isLoading && !isError && !isRefetching && hasActiveFilters !== true;
    const expected = useExpectedRows(caption, settled ? { rows: visibleRows.length, total: meta.total } : null);
    /** Empty last time: its empty state holds the room, unseen, so an empty list never flashes rows. */
    const loadingEmpty = isLoading && expected?.rows === 0;
    const skeletonRowCount = Math.min(meta.limit, expected === undefined ? meta.limit : expected.rows);
    const skeletonColumns = effectiveColumnOrder
        .filter((id) => visibilityState[id] !== false)
        .map<SkeletonColumn>((id) => {
            const columnMeta = columns.find((column) => column.id === id)?.meta as DataGridColumnMeta | undefined;
            return { id, align: columnMeta?.align, twoLines: columnMeta?.lines === 2 };
        });

    const showRefetch = isRefetching && !isLoading && visibleRows.length > 0;

    /**
     * The rows area never shifts the pager on a view switch: frozen while the next view loads,
     * eased to the new height when it lands, a full page reserved while the total exceeds one page
     * (estimated from the density and capped like the scroll viewport until a full page has been
     * measured), and an empty result keeps the height it replaced. The body is keyed by the settle
     * generation so rows shared by both views mount fresh instead of moving.
     */
    const { ref: frameRef, generation: settleGeneration } = useStableHeight<HTMLDivElement>({
        busy: isRefetching && !isLoading,
        page: hidePagination || isLoading ? undefined : { rows: visibleRows.length, limit: meta.limit, total: meta.total },
        minHeight: hidePagination
            ? undefined
            : pageHeightEstimate({
                  limit: meta.limit,
                  rowHeight,
                  chrome: headerHeight,
                  cap: SCROLL_VIEWPORT_MAX_HEIGHT,
              }),
        hold: !isLoading && visibleRows.length === 0,
    });

    /**
     * Empty state, prioritised: under filters the way out ("Clear filters") leads and the chips
     * name what narrowed the list; with no filters the page's own call to action (create) leads.
     */
    const filtered = hasActiveFilters === true;
    const clearAction =
        filtered && onClearFilters !== undefined
            ? { label: labels.clearFiltersLabel ?? t("clearFilters"), onClick: onClearFilters }
            : undefined;
    const emptyProps = resolveGridEmpty({
        filtered,
        allClear: emptyAllClear,
        illustration: emptyIllustration,
        emptyCopy: labels.empty,
        filteredCopy: labels.filtered,
        filters: activeFilterChips,
        clearAction,
        emptyAction,
        emptySecondaryAction,
    });
    /**
     * A settled list with zero rows keeps the full card (the empty state centres in it), drops the
     * "0 of 0" pager, and never scrolls sideways.
     */
    const settledEmpty = !isLoading && !isError && visibleRows.length === 0 && !(isRefetching && meta.total > 0);

    const onTableKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (visibleRows.length === 0) return;
        const target = event.target as HTMLElement;
        // Don't hijack typing inside inputs / contenteditable.
        if (target.matches('input, textarea, [contenteditable="true"]')) return;
        /**
         * Row shortcuts belong to rows. A key aimed at a control (a header's sort button, a
         * column separator, a cell's menu) keeps its native meaning — `Enter` on a button must
         * press it, not open whichever row was focused last.
         */
        const rowElement = target.closest<HTMLElement>("[data-row-index]");
        const onRow = rowElement !== null && (target === rowElement || target.closest(ROW_KEY_IGNORE) === null);
        /** `j` / `k` still step rows from anywhere in the table (they have no native meaning on a control). */
        if (!onRow && event.key !== "j" && event.key !== "k") return;
        /** Sync with a row reached by Tab or click, not only by `j` / `k`, so row keys act on it. */
        const focusedIndex = Number(target.closest<HTMLElement>("[data-row-index]")?.dataset.rowIndex);
        if (Number.isInteger(focusedIndex) && focusedIndex < visibleRows.length) lastFocusedIndex.current = focusedIndex;

        const container = event.currentTarget;
        const move = (delta: number) => {
            const next = (lastFocusedIndex.current + delta + visibleRows.length) % visibleRows.length;
            lastFocusedIndex.current = next;
            const targetRow = container.querySelector<HTMLElement>(`[data-row-index="${next}"]`);
            if (targetRow !== null) {
                targetRow.focus();
                return;
            }
            /** Windowed body: bring the row into the window first, then focus it once it mounts. */
            virtualizerRef.current?.scrollToIndex(next, { align: "auto" });
            requestAnimationFrame(() => container.querySelector<HTMLElement>(`[data-row-index="${next}"]`)?.focus());
        };

        switch (event.key) {
            case "j":
            case "ArrowDown":
                event.preventDefault();
                move(1);
                break;
            case "k":
            case "ArrowUp":
                event.preventDefault();
                move(-1);
                break;
            case "x": {
                event.preventDefault();
                const row = visibleRows[lastFocusedIndex.current];
                row.toggleSelected();
                break;
            }
            case "e": {
                if (renderSubComponent === undefined && onExpandedRowIdChange === undefined) return;
                event.preventDefault();
                const row = visibleRows[lastFocusedIndex.current];
                /** Single-row expansion: collapse everything else first. */
                setExpanded({ [row.id]: !(expanded as Record<string, boolean>)[row.id] });
                break;
            }
            case "Enter": {
                if (onRowOpen === undefined) return;
                event.preventDefault();
                const row = visibleRows[lastFocusedIndex.current];
                onRowOpen(row.original);
                break;
            }
            default: {
                const shortcut = rowShortcuts?.[event.key];
                if (shortcut === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
                const row = visibleRows[lastFocusedIndex.current];
                if (row === undefined) return;
                event.preventDefault();
                shortcut(row.original);
            }
        }
    };

    /** Ensure the focused index doesn't fall outside the new page after pagination changes. */
    useEffect(() => {
        if (lastFocusedIndex.current >= visibleRows.length) {
            lastFocusedIndex.current = Math.max(0, visibleRows.length - 1);
        }
    }, [visibleRows.length]);

    const bulkBarDocked = bulkActions !== undefined && selectedIds.size > 0;

    /**
     * Inside a `<FillPage>` (fill mode, see panel-kit `fill-page`) the root, the card and the frame
     * are a flex chain that takes the height left under the page header: the rows scroll inside the
     * viewport below, the sticky header stays, and the pager sits pinned at the card's foot. Outside
     * one, the viewport keeps its `max-height` cap and the page scrolls as before.
     */
    return (
        <div className={cn("flex flex-col gap-3", fillGrowClass)}>
            {toolbar}
            {/**
             * The wrapper traps `j` / `k` / `x` / `e` / `Enter` for row navigation. Individual
             * rows are focusable (tabIndex 0) and reachable via Tab; the wrapper just listens for
             * key events bubbling up from the active row. It carries no role: the inner `<table>`
             * provides the table semantics, and `role="grid"` would promise cell-level arrow-key
             * navigation this table doesn't implement. `role="presentation"` states exactly that: a
             * layout box with no semantics of its own, listening for keys from the rows inside it.
             */}
            <div
                role="presentation"
                data-empty={settledEmpty || loadingEmpty ? "" : undefined}
                className={cn("relative overflow-hidden rounded-lg border border-border bg-card", fillGrowClass)}
                onKeyDown={onTableKeyDown}
            >
                <div ref={frameRef} data-slot="data-grid-frame" className={fillFrameClass}>
                    {/** Desktop / tablet: real <table>. Fill mode only runs from `md` up, where this is the table. */}
                    <div
                        className={cn(
                            renderCard !== undefined ? "hidden md:block" : "block",
                            "fill-page:min-h-0 fill-page:flex-1",
                        )}
                    >
                        {/**
                         * Table uses native overflow scrolling so the sticky `<th>` cells anchor to a
                         * real CSS scroll context (Base UI's `ScrollArea` `Viewport` clips children
                         * in a way that confuses `position: sticky` on `<th>`). `overflow-auto` lets
                         * the table scroll horizontally *within its card* when columns don't fit the
                         * viewport — the global `body { overflow-x: hidden }` still prevents
                         * page-level horizontal scrolling. The `custom-scrollbar` utility in
                         * `globals.css` repaints both bars to the slim aesthetic of `<ScrollArea>`.
                         */}
                        <style ref={motionStyleRef} />
                        <div
                            ref={scrollRef}
                            data-grid={gridId}
                            onPointerOver={revealOverflow}
                            className={cn(
                                "custom-scrollbar max-h-(--data-grid-viewport-max-h) overflow-auto [&_[data-slot=table-container]]:overflow-visible",
                                fillScrollClass,
                                "fill-page:h-full",
                                /** Room under the last row for the bulk bar docked over the card's foot. */
                                bulkBarDocked && "fill-page:pb-16",
                                /** Nothing to scroll to sideways when there are no rows: only the empty state shows. */
                                (settledEmpty || loadingEmpty) && "overflow-x-hidden",
                            )}
                            style={SCROLL_VIEWPORT_STYLES[density]}
                        >
                            {showRefetch && (
                                /**
                                 * Zero-height sticky rail riding the header's lower edge: takes no room,
                                 * stays put while the body scrolls, and appears only once the load takes
                                 * a moment (the table's `aria-busy` tells screen readers).
                                 */
                                <div
                                    aria-hidden="true"
                                    className="pointer-events-none sticky start-0 top-0 z-[18] h-0"
                                    style={VIEWPORT_CELL_CONTENT_STYLE}
                                >
                                    <div
                                        className="grid-refetch-rail absolute inset-x-0 h-0.5 overflow-hidden"
                                        style={{ top: Math.max(0, headerHeight - 2) }}
                                    >
                                        <div className="grid-refetch-bar h-full w-1/3 rounded-full bg-primary" />
                                    </div>
                                </div>
                            )}
                            <DndContext
                                /**
                                 * Stable id prevents the hydration mismatch coming from dnd-kit's
                                 * auto-incrementing accessibility ids (`DndDescribedBy-N`) — those
                                 * use a module-level counter, so SSR and CSR render different values
                                 * when multiple DndContexts mount in any order. A fixed id scopes
                                 * the counter to this table.
                                 */
                                id="data-table-columns"
                                modifiers={COLUMN_DRAG_MODIFIERS}
                                {...columnDndProps}
                            >
                                {/**
                                 * Positioning context sized to the table itself (not the scroll viewport), so
                                 * the column motion measures cells relative to an element that scrolls with
                                 * them, and the drop line spans the full table height.
                                 */}
                                <div ref={motionWrapperRef} className="relative w-max min-w-full">
                                    {/**
                                     * `table-fixed` + an explicit total width make per-column widths
                                     * authoritative (content can't stretch a column) so resize handles
                                     * and overflow-clip behave predictably. `min-w-full` keeps the table
                                     * filling the viewport when the columns sum to less than it.
                                     */}
                                    <Table
                                        className="min-w-full table-fixed border-collapse"
                                        style={{ ...columnSizeVars, width: table.getTotalSize() }}
                                        aria-busy={isLoading || showRefetch || undefined}
                                        aria-rowcount={virtualize ? visibleRows.length + 1 : undefined}
                                    >
                                        {caption !== undefined && <caption className="sr-only">{caption}</caption>}
                                        <TableHeader ref={headerRef} className="[&_tr]:border-b-0">
                                            {table.getHeaderGroups().map((headerGroup) => (
                                                <TableRow key={headerGroup.id} className="border-0 hover:bg-transparent">
                                                    {headerGroup.headers.map((header) => (
                                                        <DraggableHeader
                                                            key={header.id}
                                                            header={header}
                                                            cellClass={cellClass}
                                                            headClass={headClass}
                                                            stickyPlan={stickyPlan}
                                                            isMovable={canReorder && movableIds.includes(header.column.id)}
                                                            sort={sort}
                                                            onKeyDown={onHeaderKeyDown}
                                                            actions={gridActions}
                                                            pinSide={pinSideOf(resolvedStickyConfig, header.column.id)}
                                                            resizeDirection={resizeDirection}
                                                        />
                                                    ))}
                                                </TableRow>
                                            ))}
                                        </TableHeader>
                                        <TableBody
                                            key={settleGeneration}
                                            className={cn(
                                                "transition-opacity duration-(--duration-regular) ease-out motion-reduce:transition-none",
                                                showRefetch && "opacity-60 delay-150",
                                            )}
                                        >
                                            {isError && (
                                                <TableRow>
                                                    <TableCell
                                                        colSpan={table.getVisibleLeafColumns().length}
                                                        className="bg-danger-subtle p-0 [&]:px-0 [&]:py-0"
                                                    >
                                                        <div
                                                            className={cn(
                                                                VIEWPORT_CELL_CONTENT_CLASS,
                                                                "flex items-center gap-3 px-4 py-3 text-danger",
                                                            )}
                                                            style={VIEWPORT_CELL_CONTENT_STYLE}
                                                        >
                                                            <AlertTriangle className="size-4" aria-hidden="true" />
                                                            <span className="text-sm">{labels.errorTitle}</span>
                                                            {onRetry !== undefined && (
                                                                <Button size="sm" variant="ghost" onClick={onRetry}>
                                                                    {labels.errorRetry}
                                                                </Button>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                </TableRow>
                                            )}

                                            {isLoading && !loadingEmpty ? (
                                                <DataTableSkeletonRows
                                                    columns={skeletonColumns}
                                                    rowCount={skeletonRowCount}
                                                    rowHeight={rowHeight}
                                                    rowHeightClass={rowHeightClass}
                                                    cellClass={cellClass}
                                                    stickyPlan={stickyPlan}
                                                />
                                            ) : loadingEmpty || visibleRows.length === 0 ? (
                                                /** Not a row anyone acts on: no hover tint (only its buttons are interactive). */
                                                <TableRow className="hover:bg-transparent">
                                                    <TableCell
                                                        colSpan={table.getVisibleLeafColumns().length}
                                                        className="p-0 [&]:px-0 [&]:py-0"
                                                    >
                                                        <div
                                                            className={cn(
                                                                VIEWPORT_CELL_CONTENT_CLASS,
                                                                loadingEmpty && "invisible",
                                                                "fill-page:flex fill-page:min-h-[calc(var(--dt-viewport-height,0px)-var(--dt-head-height,2.5rem))] fill-page:flex-col fill-page:justify-center",
                                                            )}
                                                            style={VIEWPORT_CELL_CONTENT_STYLE}
                                                        >
                                                            {/**
                                                             * In fill mode the scroll viewport has a fixed height, so the
                                                             * empty state takes the room under the header and centres in
                                                             * it. Outside fill mode the table sizes to its content and the
                                                             * empty state keeps its natural height (no measuring loop).
                                                             */}
                                                            <DataTableEmpty {...emptyProps} size={emptySize} />
                                                        </div>
                                                    </TableCell>
                                                </TableRow>
                                            ) : virtualize ? (
                                                <VirtualRowList
                                                    rows={visibleRows}
                                                    cellClass={cellClass}
                                                    rowHeightClass={rowHeightClass}
                                                    renderSubComponent={renderSubComponent}
                                                    renderRowOverride={renderRowOverride}
                                                    onRowOpen={rowOpen}
                                                    stickyPlan={stickyPlan}
                                                    selectedIds={selectedIds}
                                                    expandedIds={expandedIds}
                                                    scrollRef={scrollRef}
                                                    estimateRowHeight={rowHeight}
                                                    scrollMargin={headerHeight}
                                                    keepIndex={lastFocusedIndex}
                                                    expandedIndex={expandedIndex}
                                                    onVirtualizer={onVirtualizer}
                                                />
                                            ) : (
                                                <DataTableRowList
                                                    rows={visibleRows}
                                                    cellClass={cellClass}
                                                    rowHeightClass={rowHeightClass}
                                                    renderSubComponent={renderSubComponent}
                                                    renderRowOverride={renderRowOverride}
                                                    onRowOpen={rowOpen}
                                                    stickyPlan={stickyPlan}
                                                    selectedIds={selectedIds}
                                                    expandedIds={expandedIds}
                                                />
                                            )}
                                        </TableBody>
                                    </Table>
                                    <div
                                        ref={dropIndicatorRef}
                                        hidden
                                        aria-hidden="true"
                                        className="pointer-events-none absolute top-0 z-[17] w-0.5 rounded-full bg-drag-indicator"
                                        style={DROP_INDICATOR_STYLE}
                                    />
                                </div>
                            </DndContext>
                        </div>
                    </div>

                    {/**
                     * Mobile: stacked cards. Only mounted when the caller provides a card renderer and
                     * the viewport is below `md` — `md:hidden` stays as the first-paint guard.
                     */}
                    {renderCard !== undefined && isMobile && (
                        <div className="flex flex-col divide-y divide-border-subtle md:hidden">
                            {isLoading && !loadingEmpty ? (
                                <DataTableSkeletonCards count={Math.min(skeletonRowCount, SKELETON_CARDS_MAX)} />
                            ) : loadingEmpty || visibleRows.length === 0 ? (
                                <div className={cn(loadingEmpty && "invisible")}>
                                    <DataTableEmpty {...emptyProps} size={emptySize} />
                                </div>
                            ) : (
                                visibleRows.map((row) => (
                                    <DataTableCard
                                        key={row.id}
                                        onOpen={cardOpen === undefined ? undefined : () => cardOpen(row.original)}
                                    >
                                        {renderCard(row)}
                                    </DataTableCard>
                                ))
                            )}
                        </div>
                    )}
                </div>

                {hidePagination || settledEmpty || loadingEmpty ? null : (
                    <DataTablePagination
                        isLoading={isLoading}
                        meta={isLoading ? loadingMeta(meta, expected?.total) : meta}
                        limitOptions={limitOptions}
                        onPageChange={onPageChange}
                        onLimitChange={onLimitChange}
                        selectedCount={selectedIds.size}
                        labels={labels.pagination}
                        formatNumber={formatNumber}
                    />
                )}
                {/**
                 * Inside the card so that, in fill mode, the bar docks over the card's foot (just above
                 * the pager) instead of floating over the viewport; on document pages it stays fixed.
                 */}
                {bulkActions !== undefined ? (
                    <BulkActionsHost
                        selectedCount={selectedIds.size}
                        render={bulkActions}
                        table={table}
                        selectedIds={selectedIds}
                        onClear={() => onSelectedIdsChange(new Set())}
                    />
                ) : null}
            </div>
            <p aria-live="polite" className="sr-only">
                {reorderAnnouncement}
            </p>
        </div>
    );
}

function ariaSortFor(direction: "asc" | "desc" | undefined): "ascending" | "descending" | undefined {
    if (direction === "asc") return "ascending";
    if (direction === "desc") return "descending";
    return undefined;
}

/**
 * Delegated hover handler: a cell part cut short by `truncate` (or marked `data-truncate`) gets
 * its full text as a native tooltip, only while it actually overflows. One listener for the whole
 * grid instead of a tooltip per cell, and nothing is computed until the pointer arrives.
 */
function revealOverflow(event: ReactPointerEvent<HTMLElement>) {
    const target = event.target as Element;
    const el = target.closest<HTMLElement>(".truncate, [data-truncate]");
    if (el === null || !event.currentTarget.contains(el)) return;
    if (el.hasAttribute("title") && !el.hasAttribute("data-overflow-title")) return;
    const cut = el.scrollWidth > el.clientWidth + 1;
    const text = el.innerText.trim();
    if (cut && text.length > 0) {
        el.setAttribute("title", text);
        el.setAttribute("data-overflow-title", "");
    } else if (el.hasAttribute("data-overflow-title")) {
        el.removeAttribute("title");
        el.removeAttribute("data-overflow-title");
    }
}

/** What the grid lends every header (stable identity — see `latestGrid`). */
interface GridColumnActions {
    canMoveTo: (id: string, to: ColumnMoveTarget) => boolean;
    moveTo: (id: string, to: ColumnMoveTarget) => void;
    boundsOf: (id: string) => WidthBounds;
    setWidth: (id: string, width: number) => void;
    /** The column's committed width (saved, else declared). */
    widthOf: (id: string) => number;
    /** The committed width of the whole table. */
    totalWidth: () => number;
    autoFit: (id: string) => void;
    resetWidth: (id: string) => void;
    canPin: () => boolean;
    pinSideOf: (id: string) => PinSide;
    pin: (id: string, side: PinSide) => void;
}

/** One in-flight pointer resize of a header (see `DraggableHeader`). */
interface ResizeDrag {
    pointerId: number;
    startX: number;
    startWidth: number;
    startTotal: number;
    /** Latest width the pointer asked for, already clamped. */
    width: number;
    bounds: WidthBounds;
    handle: HTMLElement;
    th: HTMLElement;
    table: HTMLElement;
    paint: FrameThrottle<number>;
}

const DEFAULT_MIN_WIDTH = 80;

/** Utility columns that keep their declared width: no resize handle and no fit / reset entries. */
const FIXED_WIDTH_COLUMNS: ReadonlySet<string> = new Set(["select", "actions"]);

/**
 * The column's resize handle: an 8px grab strip on the header cell's inline-end edge, exactly where
 * the band's separator tick sits. Its line is drawn by panel-kit's `table-head.css`
 * (`data-column-resize`): invisible at rest, the edge full height in `--border-strong` while the
 * header is hovered, 2px `--control` under the pointer, 2px `--ring` for keyboard focus or a live
 * drag. Never a filled slab: the old 6px violet hover read as a stray focus bar.
 */
export const COLUMN_RESIZE_HANDLE_CLASS =
    "absolute inset-y-0 end-0 z-20 block w-2 cursor-col-resize touch-none select-none outline-none";

/** The scroll viewport's height cap; the page floor the frame reserves is capped by the same value. */
const SCROLL_VIEWPORT_MAX_HEIGHT = "calc(100dvh - 22rem)";
/** Per density: the viewport cap plus the header's height, which the empty state subtracts to centre under it. */
const SCROLL_VIEWPORT_STYLES = Object.fromEntries(
    Object.entries(HEAD_HEIGHTS).map(([density, head]) => [
        density,
        { "--data-grid-viewport-max-h": SCROLL_VIEWPORT_MAX_HEIGHT, "--dt-head-height": `${head}px` } as CSSProperties,
    ]),
) as Record<DataTableDensity, CSSProperties>;

/** Pages longer than this render windowed (the 100-row page size; 50 and below render in full). */
const VIRTUALIZE_MIN_ROWS = 60;

/** Phone cards drawn while loading: about one screen. */
const SKELETON_CARDS_MAX = 8;

/** The pager's numbers while the list loads: last time's total, so its text already has its width. */
function loadingMeta(meta: PaginationMeta, total: number = meta.limit): PaginationMeta {
    return { ...meta, total, lastPage: Math.max(1, Math.ceil(total / meta.limit)) };
}

/**
 * Row-height class → its content clamp (density × line count), so a body row can size its clamp
 * from the class it already gets. Every row class is unique across densities and line counts.
 */
const CLAMP_BY_ROW_CLASS: ReadonlyMap<string, string> = new Map(
    Object.values(DENSITY_CLASSES).flatMap((entry) => [
        [entry.row[1], entry.clamp[1]] as const,
        [entry.row[2], entry.clamp[2]] as const,
    ]),
);
const DEFAULT_MAX_WIDTH = 640;
/** Width of a column that declares none (TanStack's own default). */
const DEFAULT_WIDTH = 150;

/** Clicks on these open their own thing, never the row. */
const ROW_KEY_IGNORE =
    "button, a, select, [role='button'], [role='menuitem'], [role='separator'], [role='checkbox'], [role='switch']";

interface DraggableHeaderProps<TData extends RowData> {
    header: Header<TData, unknown>;
    cellClass: string;
    /** The density's header height (`DENSITY_CLASSES[density].head`). */
    headClass: string;
    stickyPlan: StickyPlan;
    /** Visible, unpinned, and the grid has a column-order setter. */
    isMovable: boolean;
    onKeyDown: (id: string, event: KeyboardEvent<HTMLTableCellElement>) => boolean;
    /** Active server sort, mirrored to `aria-sort` on the column that drives it. */
    sort: SortState | undefined;
    actions: GridColumnActions;
    /** Passed (not read from `actions`) so a pin change re-renders the header's menu. */
    pinSide: PinSide;
    resizeDirection: "ltr" | "rtl";
}

/**
 * `<th>` that registers with the column `DndContext`. The cell itself never moves from React —
 * the grid's column-motion engine translates it together with every body cell sharing its
 * `data-col`. `useDraggable` only supplies the grip's listeners and the node rect auto-scroll uses.
 *
 * Leading-divider suppression is decided by the sticky plan: any column pinned to the start side
 * sits flush with the row gutter, so the inline `before:` divider is hidden. End-side pinned
 * cells keep their leading divider (it separates the actions column from the data band).
 */
function DraggableHeader<TData extends RowData>({
    header,
    cellClass,
    headClass,
    stickyPlan,
    isMovable,
    onKeyDown,
    sort,
    actions,
    pinSide,
    resizeDirection,
}: DraggableHeaderProps<TData>) {
    const t = useTranslations("DataGrid.columns");
    const columnId = header.column.id;
    const columnMeta = header.column.columnDef.meta as DataGridColumnMeta | undefined;
    /**
     * Every data column resizes unless its definition opts out with `meta.resizable: false`. The
     * utility columns (row selection, row actions) keep their width: their handle sat right beside
     * the select-all checkbox and lit up as a violet bar whenever the pointer crossed it.
     */
    const canResize = columnMeta?.resizable !== false && !FIXED_WIDTH_COLUMNS.has(columnId);
    const menu = useMemo<ColumnMenuActions>(
        () => ({
            movable: isMovable,
            canMove: (to) => actions.canMoveTo(columnId, to),
            move: (to) => actions.moveTo(columnId, to),
            pinSide: actions.canPin() ? pinSide : null,
            pin: (side) => actions.pin(columnId, side),
            resizable: canResize,
            autoFit: () => actions.autoFit(columnId),
            resetWidth: () => actions.resetWidth(columnId),
        }),
        [actions, columnId, isMovable, pinSide, canResize],
    );
    /** The sort key the header renderer reports (see `onSortKey`); falls back to the column id. */
    const [sortKey, setSortKey] = useState<string | undefined>(undefined);
    const sortDirection = sort !== undefined && sort.id === (sortKey ?? header.column.id) ? sort.direction : undefined;
    const placement = stickyPlan.get(header.column.id);
    const sticky = resolveStickyHeader(placement);
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: header.column.id,
        disabled: !isMovable,
    });

    /** Width is read from the table-level CSS var so a resize commit never rewrites this cell's style. */
    const widthValue = columnWidthValue(header.column.id);
    const widthStyle: CSSProperties = { width: widthValue, minWidth: widthValue };

    /**
     * Pointer-drag resize, painted in the DOM (see `./column-resize.ts`). While the pointer moves,
     * only this `<th>`'s width and the `<table>`'s width change, once per frame — the fixed table
     * layout takes every column width from the header row, so the body follows with no React
     * render and no restyle of the body cells. A pinned column that other pinned columns are
     * offset from also writes its width variable, so the rest of its cluster moves with it. The
     * release commits the width to React and `localStorage` once.
     */
    const drag = useRef<ResizeDrag | null>(null);
    const endDrag = (commit: boolean) => {
        const state = drag.current;
        if (state === null) return;
        drag.current = null;
        state.paint.cancel();
        state.handle.removeAttribute("data-resizing");
        const sizeVar = columnSizeVar(columnId);
        const changed = commit && state.width !== state.startWidth;
        const width = changed ? state.width : state.startWidth;
        /**
         * Hand the cell back to the CSS variable, written first so no frame paints the old width;
         * React writes the same values when it commits the new sizing.
         */
        state.table.style.setProperty(sizeVar, String(width));
        state.table.style.width = `${state.startTotal - state.startWidth + width}px`;
        state.th.style.width = widthValue;
        state.th.style.minWidth = widthValue;
        if (changed) actions.setWidth(columnId, width);
    };
    const onResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || drag.current !== null) return;
        const handle = event.currentTarget;
        const th = handle.closest("th");
        const tableEl = handle.closest("table");
        if (th === null || tableEl === null) return;
        event.stopPropagation();
        handle.setPointerCapture(event.pointerId);
        handle.setAttribute("data-resizing", "true");
        const startWidth = actions.widthOf(columnId);
        const startTotal = actions.totalWidth();
        const hasDependents = placement !== undefined && !placement.isEdge;
        const sizeVar = columnSizeVar(columnId);
        drag.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startWidth,
            startTotal,
            width: startWidth,
            bounds: actions.boundsOf(columnId),
            handle,
            th,
            table: tableEl,
            paint: createFrameThrottle<number>((width) => {
                const px = `${width}px`;
                th.style.width = px;
                th.style.minWidth = px;
                tableEl.style.width = `${startTotal - startWidth + width}px`;
                if (hasDependents) tableEl.style.setProperty(sizeVar, String(width));
            }),
        };
    };
    const onResizePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const state = drag.current;
        if (state === null || event.pointerId !== state.pointerId) return;
        state.width = resolveDragWidth(state.startWidth, state.startX, event.clientX, resizeDirection === "rtl", state.bounds);
        state.paint.schedule(state.width);
    };
    const onResizePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (drag.current === null || event.pointerId !== drag.current.pointerId) return;
        endDrag(event.type !== "pointercancel");
    };
    useEffect(() => () => drag.current?.paint.cancel(), []);

    return (
        <ColumnDragHandleProvider
            attributes={attributes}
            listeners={listeners}
            isDragging={isDragging}
            isDraggable={isMovable}
            onSortKey={setSortKey}
            menu={menu}
        >
            <TableHead
                ref={setNodeRef}
                data-col={header.column.id}
                scope="col"
                aria-sort={ariaSortFor(sortDirection)}
                {...(sticky?.dataAttrs ?? {})}
                onKeyDown={isMovable ? (event) => void onKeyDown(header.column.id, event) : undefined}
                /**
                 * Sticky on each `<th>` (not the `<thead>`) — `<thead>` sticky breaks when there's
                 * an inner `overflow-x-auto` ancestor. Cell-level sticky anchors directly to the
                 * outer scroll viewport every time. The vertical-sticky lives here; horizontal
                 * sticky offsets come from `stickyPlan` via `resolveStickyHeader`.
                 */
                className={cn(
                    cellClass,
                    /**
                     * `z-[15]` keeps every header (sticky-on-top only AND sticky-on-both-axes)
                     * above the body cells during vertical scroll. Body sticky cells live at
                     * 10/11; the corner cells (horizontal + vertical sticky) override this to
                     * 20/21 from `sticky?.style.zIndex`, so the corner still wins all stacking
                     * ties — without that bump, body sticky cells with z-index 11 used to paint
                     * OVER the non-pinned header during vertical scroll.
                     */
                    "relative sticky top-0 z-[15] overflow-hidden py-0",
                    headClass,
                    /**
                     * Band, rule, inline-end separator and label colour come from panel-kit's
                     * `TABLE_HEAD_CLASS` (spec §4.6), painted on each `<th>` so they ride the sticky
                     * header and the pinned cells.
                     */
                    columnMeta?.align === "end" ? "text-end" : "text-start",
                    "group/header",
                    sticky?.className,
                    /**
                     * Select column overrides:
                     *  - `!px-2` collapses the density's wide horizontal padding so the 16px
                     *    checkbox actually fits inside the 44px column without visual cropping.
                     *  - `min-w-12 overflow-visible` keeps the 3px focus ring drawn in full.
                     */
                    header.column.id === "select" && "!px-2 min-w-12 overflow-visible",
                    columnMeta?.headerClassName,
                )}
                style={{ ...sticky?.style, ...widthStyle }}
            >
                {header.isPlaceholder ? null : typeof header.column.columnDef.header === "string" ? (
                    /** Plain string headers get the same typography as {@link DataTableColumnHeader} titles. */
                    <span title={header.column.columnDef.header} className="block truncate">
                        {header.column.columnDef.header}
                    </span>
                ) : (
                    flexRender(header.column.columnDef.header, header.getContext())
                )}
                {canResize && (
                    /**
                     * The column's edge: drag to resize, double-click to fit the content. Focusable
                     * with the splitter pattern — arrows resize (Shift for bigger steps), Enter fits,
                     * Home restores the declared width.
                     */
                    <div
                        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a focusable separator is the ARIA splitter pattern; <hr> can't take focus or keys
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={t("resize")}
                        aria-valuenow={Math.round(header.getSize())}
                        aria-valuemin={actions.boundsOf(columnId).min}
                        aria-valuemax={actions.boundsOf(columnId).max}
                        tabIndex={0}
                        onPointerDown={onResizePointerDown}
                        onPointerMove={onResizePointerMove}
                        onPointerUp={onResizePointerEnd}
                        onPointerCancel={onResizePointerEnd}
                        onLostPointerCapture={onResizePointerEnd}
                        onDoubleClick={() => actions.autoFit(columnId)}
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => {
                            if (event.altKey || event.metaKey || event.ctrlKey) return;
                            const result = resolveKeyboardResize(
                                header.getSize(),
                                event.key,
                                event.shiftKey,
                                resizeDirection === "rtl",
                                actions.boundsOf(columnId),
                            );
                            if (result === null) return;
                            event.preventDefault();
                            event.stopPropagation();
                            if (result.kind === "set") actions.setWidth(columnId, result.width);
                            else if (result.kind === "fit") actions.autoFit(columnId);
                            else actions.resetWidth(columnId);
                        }}
                        data-column-resize=""
                        className={COLUMN_RESIZE_HANDLE_CLASS}
                    />
                )}
            </TableHead>
        </ColumnDragHandleProvider>
    );
}

interface RowListProps<TData extends RowData> {
    rows: Row<TData>[];
    cellClass: string;
    rowHeightClass: string;
    renderSubComponent?: SubRowRenderer<TData>;
    renderRowOverride?: (row: Row<TData>) => ReactNode | undefined;
    onRowOpen?: (row: TData) => void;
    stickyPlan: StickyPlan;
    /** Read straight from the grid's props so each row's memo sees its own selection flip. */
    selectedIds: ReadonlySet<string>;
    expandedIds: Record<string, boolean>;
}

/** The body's data rows, rendered in full (pages short enough not to window). */
function DataTableRowList<TData extends RowData>({
    rows,
    cellClass,
    rowHeightClass,
    renderSubComponent,
    renderRowOverride,
    onRowOpen,
    stickyPlan,
    selectedIds,
    expandedIds,
}: RowListProps<TData>) {
    return (
        <>
            {rows.map((row, rowIndex) => (
                <DataTableBodyRow
                    key={row.id}
                    row={row}
                    cells={row.getVisibleCells()}
                    rowIndex={rowIndex}
                    isSelected={selectedIds.has(row.id)}
                    isExpanded={expandedIds[row.id] === true}
                    cellClass={cellClass}
                    rowHeightClass={rowHeightClass}
                    renderSubComponent={renderSubComponent}
                    rowOverride={renderRowOverride?.(row)}
                    onRowOpen={onRowOpen}
                    stickyPlan={stickyPlan}
                />
            ))}
        </>
    );
}

interface VirtualRowListProps<TData extends RowData> extends RowListProps<TData> {
    scrollRef: RefObject<HTMLDivElement | null>;
    /** First-guess row height (the density's); real heights are measured as rows mount. */
    estimateRowHeight: number;
    /** Offset of the first body row inside the scroll content (the sticky header's height). */
    scrollMargin: number;
    /** The focused row stays mounted even when scrolled out of the window, so `j` / `k` never lose it. */
    keepIndex: RefObject<number>;
    /** The open Quick Edit row (or -1) stays mounted too, so its form never unmounts mid-edit. */
    expandedIndex: number;
    /** Receives the virtualizer so keyboard navigation can scroll an unmounted row into the window. */
    onVirtualizer: (virtualizer: Virtualizer<HTMLDivElement, Element> | null) => void;
}

/**
 * Windowed body for long pages: only the rows near the viewport (plus overscan) are in the DOM,
 * with spacer rows standing in for the rest so the scrollbar and sticky columns behave as if every
 * row were there. Rows are measured as they mount (and re-measured by a `ResizeObserver` when an
 * open Quick Edit or undo strip changes height), so mixed row heights scroll without jumps.
 * Each rendered row carries `aria-rowindex` and the table `aria-rowcount`, so assistive tech still
 * reports "row 57 of 100".
 *
 * A scroll tick re-renders this list, but every row still in the window gets equal props and
 * skips at its memo boundary — only rows entering the window render.
 */
function VirtualRowList<TData extends RowData>({
    rows,
    scrollRef,
    estimateRowHeight,
    scrollMargin,
    keepIndex,
    expandedIndex,
    onVirtualizer,
    selectedIds,
    expandedIds,
    renderRowOverride,
    ...rowProps
}: VirtualRowListProps<TData>) {
    // oxlint-disable-next-line react/incompatible-library -- the window is read fresh from the virtualizer on every render; nothing here memoizes its getters
    const virtualizer = useVirtualizer<HTMLDivElement, Element>({
        count: rows.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => estimateRowHeight,
        getItemKey: (index) => rows[index]?.id ?? index,
        overscan: 8,
        scrollMargin,
        /**
         * Render rows in the next scheduler slice instead of synchronously inside the scroll
         * event; the overscan covers the frame it takes.
         */
        useFlushSync: false,
        rangeExtractor: (range) =>
            keepInRange(keepInRange(defaultRangeExtractor(range), keepIndex.current, range.count), expandedIndex, range.count),
    });
    useEffect(() => {
        onVirtualizer(virtualizer);
        return () => onVirtualizer(null);
    }, [virtualizer, onVirtualizer]);

    const items = virtualizer.getVirtualItems();
    const colSpan = rows[0]?.getVisibleCells().length ?? 1;
    const out: ReactNode[] = [];
    /** Spacers fill every gap — including the one a kept-focused row opens far from the window. */
    let cursor = scrollMargin;
    for (const item of items) {
        const row = rows[item.index];
        if (item.start > cursor) out.push(<SpacerRow key={`gap-${item.index}`} height={item.start - cursor} colSpan={colSpan} />);
        out.push(
            <DataTableBodyRow
                key={row.id}
                row={row}
                cells={row.getVisibleCells()}
                rowIndex={item.index}
                virtualIndex={item.index}
                measureRef={virtualizer.measureElement}
                isSelected={selectedIds.has(row.id)}
                isExpanded={expandedIds[row.id] === true}
                rowOverride={renderRowOverride?.(row)}
                {...rowProps}
            />,
        );
        cursor = item.end;
    }
    const tail = virtualizer.getTotalSize() + scrollMargin - cursor;
    if (tail > 0) out.push(<SpacerRow key="gap-end" height={tail} colSpan={colSpan} />);
    return <>{out}</>;
}

function SpacerRow({ height, colSpan }: { height: number; colSpan: number }) {
    return (
        <tr aria-hidden="true" className="border-0" style={{ height }}>
            <td aria-hidden="true" colSpan={colSpan} className="p-0" />
        </tr>
    );
}

interface BodyRowProps<TData extends RowData> {
    row: Row<TData>;
    /**
     * `row.getVisibleCells()` — memoized by the table on the column set, order and visibility,
     * so its identity doubles as the row's layout key for the memo boundary.
     */
    cells: Cell<TData, unknown>[];
    rowIndex: number;
    /** Set when the body is windowed: the row's index for the virtualizer + `aria-rowindex`. */
    virtualIndex?: number;
    measureRef?: (element: Element | null) => void;
    isSelected: boolean;
    isExpanded: boolean;
    cellClass: string;
    rowHeightClass: string;
    renderSubComponent?: SubRowRenderer<TData>;
    /** When set, the row's cells are replaced by this node (Gmail-style trash-with-undo). */
    rowOverride?: ReactNode;
    onRowOpen?: (row: TData) => void;
    stickyPlan: StickyPlan;
}

/**
 * Memo boundary for a body row: a selection flip, a keypress or a parent render re-renders only
 * the rows whose own props changed (see `bodyRowPropsEqual`).
 */
const DataTableBodyRow = memo(function DataTableBodyRow<TData extends RowData>({
    row,
    cells,
    rowIndex,
    virtualIndex,
    measureRef,
    isSelected,
    isExpanded,
    cellClass,
    rowHeightClass,
    renderSubComponent,
    rowOverride,
    onRowOpen,
    stickyPlan,
}: BodyRowProps<TData>) {
    const visibleCellCount = cells.length;
    /** The content clamp that matches the row (36px at one line, 28px at compact one-line, 40px at two lines). */
    const clampClass = CLAMP_BY_ROW_CLASS.get(rowHeightClass) ?? DENSITY_CLASSES.cozy.clamp[1];
    /** Windowed rows of every kind register with the virtualizer, so an open editor is measured too. */
    const windowProps = {
        ref: measureRef,
        "data-index": virtualIndex,
        "aria-rowindex": virtualIndex === undefined ? undefined : virtualIndex + 2,
    };

    /**
     * Row override wins over QuickEdit expansion — a pending-undo strip stays visible even if
     * the operator started a Quick Edit on the same row before clicking trash.
     */
    if (rowOverride !== undefined) {
        return (
            <TableRow {...windowProps} className="border-border border-y bg-inset">
                <TableCell colSpan={visibleCellCount} className="p-0">
                    <div className={VIEWPORT_CELL_CONTENT_CLASS} style={VIEWPORT_CELL_CONTENT_STYLE}>
                        {rowOverride}
                    </div>
                </TableCell>
            </TableRow>
        );
    }

    /**
     * Quick Edit takes over the entire row WordPress-style — when expanded, the row's regular
     * cells are replaced by a single full-width cell hosting the editor. The inner wrapper
     * applies {@link VIEWPORT_CELL_CONTENT_CLASS} so the form pins to the visible viewport width
     * instead of stretching across the full scrollable table — every field + button reachable
     * without horizontal scroll.
     */
    if (isExpanded && renderSubComponent !== undefined) {
        return (
            <TableRow {...windowProps} className="border-selected-border border-y bg-inset">
                <TableCell colSpan={visibleCellCount} className="p-0">
                    <div className={VIEWPORT_CELL_CONTENT_CLASS} style={VIEWPORT_CELL_CONTENT_STYLE}>
                        {renderSubComponent(row)}
                    </div>
                </TableCell>
            </TableRow>
        );
    }

    return (
        <TableRow
            {...windowProps}
            tabIndex={0}
            data-row-index={rowIndex}
            data-row-id={row.id}
            data-state={isSelected ? "selected" : undefined}
            aria-current={isExpanded ? "true" : undefined}
            className={cn(
                rowHeightClass,
                /**
                 * Row owns the painted background; sticky cells set `bg-inherit` so the same
                 * state colour shows under the pinned columns. Every state colour MUST be fully
                 * opaque — sticky cells with an alpha background let the non-sticky body cells
                 * (currently scrolled behind them) bleed through, which surfaced as ghost text
                 * overlapping the product name on hover. The translucent `--accent` hover therefore
                 * rides on `background-image` (a one-colour gradient) over the opaque `bg-card`, and a
                 * selected row swaps to the opaque `bg-selected` / `bg-selected-hover` pair (spec §4.6).
                 */
                "bg-card outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                "group/row hover:bg-card hover:bg-[linear-gradient(hsl(var(--accent)),hsl(var(--accent)))]",
                "focus-visible:bg-[linear-gradient(hsl(var(--accent)),hsl(var(--accent)))]",
                onRowOpen !== undefined && "cursor-pointer",
                (isSelected || isExpanded) && "bg-selected hover:bg-none hover:bg-selected-hover",
            )}
            onClick={(event) => {
                if (onRowOpen !== undefined && isRowOpenClick(event)) onRowOpen(row.original);
            }}
        >
            {cells.map((cell) => {
                const widthValue = columnWidthValue(cell.column.id);
                const placement = stickyPlan.get(cell.column.id);
                const sticky = resolveStickyCell(placement);
                const widthStyle: CSSProperties = { width: widthValue, minWidth: widthValue };
                return (
                    <TableCell
                        key={cell.id}
                        data-col={cell.column.id}
                        {...(sticky?.dataAttrs ?? {})}
                        className={cn(
                            cellClass,
                            /** Clip overflow so a too-wide cell never spills into its neighbour (content truncates). */
                            "overflow-hidden",
                            /**
                             * No column separators in the body (spec §4.6): the header's ticks mark the
                             * columns, and rows read as hairline-separated lines.
                             */
                            "relative",
                            (cell.column.columnDef.meta as DataGridColumnMeta | undefined)?.align === "end" && "text-end",
                            sticky?.className,
                            /** Select-column padding overrides for the checkbox column. */
                            cell.column.id === "select" && "!px-2 min-w-12 overflow-visible",
                            (cell.column.columnDef.meta as { cellClassName?: string } | undefined)?.cellClassName,
                        )}
                        style={{ ...sticky?.style, ...widthStyle }}
                    >
                        {/**
                         * Every row is exactly its height (density x line count): the clamp caps a cell at
                         * its content box, so no column can grow its row. Long text belongs on one line with
                         * an ellipsis (`truncate` + `title`), and the full text in the row's detail sheet.
                         * The type scope tightens the lines so a two-line stack centres in its row.
                         */}
                        <div data-slot="data-grid-cell" className={cn(CELL_CLAMP_CLASS, CELL_TYPE_CLASS, clampClass)}>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </div>
                    </TableCell>
                );
            })}
        </TableRow>
    );
}, bodyRowPropsEqual) as <TData extends RowData>(props: BodyRowProps<TData>) => ReactElement;

interface BulkActionsHostProps<TData extends RowData> {
    selectedCount: number;
    selectedIds: ReadonlySet<string>;
    render: BulkActionsRenderer<TData>;
    table: TableInstance<TData>;
    onClear: () => void;
}

/**
 * Mounts the bulk-actions renderer on the first selection and keeps it mounted afterwards, handing it
 * the last non-empty selection while closed. Unmounting on an empty selection cut the bar's exit
 * animation and yanked any dialog it had open (a confirm that clears the selection on success) off
 * screen mid-close. The bar reads the live open state from `BulkBarOpenContext`.
 */
function BulkActionsHost<TData extends RowData>({
    selectedCount,
    selectedIds,
    render,
    table,
    onClear,
}: BulkActionsHostProps<TData>) {
    const open = selectedCount > 0;
    const [hasOpened, setHasOpened] = useState(open);
    if (open && !hasOpened) setHasOpened(true);
    const shownIds = useFrozenWhileClosing(selectedIds, open);
    if (!hasOpened) return null;
    return (
        <BulkBarOpenContext.Provider value={open}>
            {render({ table, selectedIds: shownIds, clearSelection: onClear })}
        </BulkBarOpenContext.Provider>
    );
}

/** Re-export a small grab-bag so consumers can avoid deep imports. */
export type { LucideIcon };
