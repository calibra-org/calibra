"use client";

import { OverlayTarget } from "@calibra/panel-kit";
import type { Locale } from "@calibra/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { parseAsBoolean, parseAsString } from "nuqs";
import { memo, useCallback, useMemo, useState } from "react";

import { ShortcutsDialog } from "#/components/shortcuts-dialog";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import {
    buildFilterChips,
    type Row,
    type ColumnDef,
    DataTable,
    DataTableToolbar,
    DataTableViewOptions,
    useColumnState,
    useFilterPanelLabels,
    useSelectionState,
} from "#/components/ui/data-grid";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { OnboardingHint } from "#/components/ui/onboarding-hint";
import { Tabs, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { toast } from "#/components/ui/toast";
import { Download, FilePen, PackagePlus, Plus, Star, Upload } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useDuplicateProduct, useTrashProducts } from "#/lib/products/mutations";
import { type StockLevel, useProductCountsByStatus, useProductsList } from "#/lib/products/queries";
import {
    type FacetColumnMap,
    singleSortToTableView,
    tableViewToSingleSort,
    useFacetValuesFromQuery,
    useSetFacetValue,
    useTableView,
} from "#/lib/table-view";
import type { AdminProduct, ProductStatus, TaxonomyKind, TaxonomyRef } from "#/lib/types";

import { tabStripClass, tabStripListClass } from "../_shared/tab-strip";
import { taxonomyDetailSheet } from "../_taxonomy-shared/taxonomy-detail-sheet-definition";
import { taxonomyTargetToEntity } from "../_taxonomy-shared/taxonomy-entity";

import { BulkActions } from "./bulk-actions";
import { buildProductColumns, productStatusTone, StockCell } from "./columns";
import { useProductFilters } from "./filters";
import { QuickEditPanel } from "./quick-edit/quick-edit-panel";
import { RemoveProductDialog, type RemoveProductTarget } from "./remove-product-dialog";
import { useProductsListShortcuts } from "./shortcuts";

const TABLE_ID = "products.list";
const STATUS_TABS: (ProductStatus | "any")[] = ["any", "publish", "draft", "pending"];
const TRASH_TAB = "trash" as const;
const TAB_VALUES: readonly string[] = [...STATUS_TABS, TRASH_TAB];
type TabValue = ProductStatus | "any" | typeof TRASH_TAB;
const LOW_STOCK_THRESHOLD = 5;

/**
 * {@link useTableView} options, hoisted so their identity is stable: the hook memoises `query` and
 * every setter on `extras`, so an inline literal rebuilt them (and with them the columns) on every
 * render.
 */
const TABLE_VIEW_OPTIONS = {
    extras: {
        q: parseAsString.withDefault(""),
        status: parseAsString.withDefault(""),
        only_trashed: parseAsBoolean.withDefault(false),
        stock_status: parseAsString.withDefault(""),
        stock_level: parseAsString.withDefault(""),
        category: parseAsString.withDefault(""),
        brand: parseAsString.withDefault(""),
        tag: parseAsString.withDefault(""),
        on_sale: parseAsBoolean.withDefault(false),
        has_image: parseAsBoolean.withDefault(false),
        favorites: parseAsBoolean.withDefault(false),
    },
};

/** Stable row id accessor, so DataTable doesn't receive a new `getRowId` every render. */
const getProductRowId = (row: AdminProduct) => String(row.id);

/**
 * Toolbar facets that are filterable columns ride the grammar as `filter[]=<col>:in:…` (read from +
 * written to `query.filter`). `type` is the `type` column; `visibility` projects onto the
 * `catalog_visibility` column. Every other facet (`stock_status`, `stock_level`, pivots) is a
 * bespoke extra the runtime can't model as a column WHERE.
 */
const FACET_COLUMN_MAP: FacetColumnMap = {
    type: { field: "type", op: "in" },
    visibility: { field: "catalog_visibility", op: "in" },
};

/**
 * Top-level client component for the Products list page. Wires the {@link DataTable} abstraction
 * to the products query, hosts the status segmented control, the toolbar's facet filters, and the
 * Quick Edit sub-row. Pagination, sort, search, and every facet value live in the URL via
 * {@link useDataTable}, so deep-linking and the browser back button work without extra plumbing.
 */
export function ProductsList() {
    const t = useTranslations("Products.list");
    const statusT = useTranslations("ProductStatus");
    const stockT = useTranslations("StockStatus");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const queryClient = useQueryClient();

    const { facets, toggles } = useProductFilters();

    /**
     * URL-as-wire state. `page` / `limit` / `sort[]` plus the column facets (`type`,
     * `catalog_visibility`, `featured`) come from the TableView grammar in `query`; everything
     * below is a bespoke top-level extra keyed by its EXACT wire key so the URL, the params, and
     * the request read identically. The tab strip is computed from `status` + `only_trashed`.
     */
    const tv = useTableView(TABLE_VIEW_OPTIONS);

    const ui = useColumnState({
        id: TABLE_ID,
        /**
         * Visibility, brand and categories start hidden so the default column set fits a 1440px
         * viewport without horizontal scrolling; operators can bring them back from "View".
         */
        defaultColumnVisibility: {
            tags: false,
            views: false,
            inventory: false,
            salePeriod: false,
            createdAt: false,
            visibility: false,
            brand: false,
            categories: false,
        },
        /**
         * Pin select / favorite / image / name to the inline-start edge so the operator's primary
         * anchors (selection + the product itself) stay visible while the row scrolls
         * horizontally. Operators can re-pin from the header menu; this is the default.
         */
        defaultPinning: { start: ["select", "favorite", "image", "name"], end: ["actions"] },
    });

    const filterPanelLabels = useFilterPanelLabels();

    const selection = useSelectionState();

    const onlyTrashed = tv.only_trashed;
    const status: ProductStatus | "any" = useMemo(() => {
        if (onlyTrashed) return "any";
        const value = tv.status;
        if (value === "publish" || value === "draft" || value === "pending" || value === "private") return value;
        return "any";
    }, [tv.status, onlyTrashed]);

    const activeTab: TabValue = onlyTrashed ? TRASH_TAB : status;

    /** `type` + `visibility` read from `filter[]` (grammar-first); the remaining facets are
     *  bespoke extras projected onto the same `Record<string, string[]>` shape the toolbar wants. */
    const columnFacetValues = useFacetValuesFromQuery(tv.query, FACET_COLUMN_MAP);
    const setColumnFacet = useSetFacetValue(tv.query, tv.setFilter, FACET_COLUMN_MAP);

    const facetValues = useMemo<Record<string, string[]>>(
        () => ({
            ...columnFacetValues,
            stock_status: csvToArray(tv.stock_status),
            stock_level: tv.stock_level.length > 0 ? [tv.stock_level] : [],
            category: csvToArray(tv.category),
            brand: csvToArray(tv.brand),
            tag: csvToArray(tv.tag),
        }),
        [columnFacetValues, tv.stock_status, tv.stock_level, tv.category, tv.brand, tv.tag],
    );

    const setFacetValues = useCallback(
        (key: string, values: string[]) => {
            if (key === "type" || key === "visibility") {
                setColumnFacet(key, values);
                return;
            }
            switch (key) {
                case "stock_status":
                    tv.setStock_status(values.join(","));
                    break;
                case "stock_level":
                    tv.setStock_level(values[0] ?? "");
                    break;
                case "category":
                    tv.setCategory(values.join(","));
                    break;
                case "brand":
                    tv.setBrand(values.join(","));
                    break;
                case "tag":
                    tv.setTag(values.join(","));
                    break;
            }
        },
        [setColumnFacet, tv],
    );

    /** `featured` is a filterable column toggle → `filter[]=featured:eq:true`; `on_sale` /
     *  `has_image` / `favorites` are bespoke extras (the last narrows to the admin's starred set). */
    const featuredActive = useMemo(
        () => tv.query.filter.some((f) => f.field === "featured" && f.op === "eq" && f.value === true),
        [tv.query.filter],
    );
    const toggleValues = useMemo<Record<string, boolean>>(
        () => ({ fav: tv.favorites, onSale: tv.on_sale, featured: featuredActive, hasImage: tv.has_image }),
        [tv.favorites, tv.on_sale, featuredActive, tv.has_image],
    );
    const setToggleValue = useCallback(
        (key: string, value: boolean) => {
            switch (key) {
                case "fav":
                    tv.setFavorites(value);
                    break;
                case "onSale":
                    tv.setOn_sale(value);
                    break;
                case "featured": {
                    const others = tv.query.filter.filter((f) => f.field !== "featured");
                    tv.setFilter(value ? [...others, { field: "featured", op: "eq", value: true }] : others);
                    break;
                }
                case "hasImage":
                    tv.setHas_image(value);
                    break;
            }
        },
        [tv],
    );

    const sort = useMemo(() => tableViewToSingleSort(tv.query.sort), [tv.query.sort]);
    const setSort = useCallback((next: typeof sort) => tv.setSort(singleSortToTableView(next)), [tv.setSort]);

    const { data: statusCounts } = useProductCountsByStatus();

    const { data, isPending, isError, refetch } = useProductsList({
        query: tv.query,
        q: tv.q.length > 0 ? tv.q : undefined,
        status,
        stock_status: tv.stock_status.length > 0 ? tv.stock_status : undefined,
        stock_level: tv.stock_level.length > 0 ? (tv.stock_level as StockLevel) : undefined,
        category: tv.category.length > 0 ? tv.category : undefined,
        brand: tv.brand.length > 0 ? tv.brand : undefined,
        tag: tv.tag.length > 0 ? tv.tag : undefined,
        on_sale: tv.on_sale ? true : undefined,
        has_image: tv.has_image ? true : undefined,
        only_trashed: onlyTrashed ? true : undefined,
        favorites: tv.favorites ? true : undefined,
    });

    const rows = data?.data ?? [];
    const meta = data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };

    const hasActiveFilters = useMemo(
        () =>
            tv.q.length > 0 ||
            tv.query.filter.length > 0 ||
            tv.stock_status.length > 0 ||
            tv.stock_level.length > 0 ||
            tv.category.length > 0 ||
            tv.brand.length > 0 ||
            tv.tag.length > 0 ||
            tv.favorites ||
            tv.on_sale ||
            tv.has_image ||
            tv.status.length > 0 ||
            tv.only_trashed,
        [
            tv.q,
            tv.query.filter,
            tv.stock_status,
            tv.stock_level,
            tv.category,
            tv.brand,
            tv.tag,
            tv.favorites,
            tv.on_sale,
            tv.has_image,
            tv.status,
            tv.only_trashed,
        ],
    );

    /** Single write — clears the `filter[]` facets (type/visibility/featured), every bespoke extra,
     *  AND the status tab (`status` / `only_trashed`), so "Clear all filters" returns to "All". */
    const clearAllFilters = useCallback(() => {
        tv.resetFilters({
            q: "",
            status: "",
            only_trashed: false,
            stock_status: "",
            stock_level: "",
            category: "",
            brand: "",
            tag: "",
            favorites: false,
            on_sale: false,
            has_image: false,
        });
    }, [tv]);

    /**
     * Quick Edit expansion is keyed by the TanStack row id (a stringified product id). Driving
     * it from a single piece of state here enforces single-row expansion across both the menu
     * trigger and the keyboard `e` shortcut.
     */
    const [expandedRowId, setExpandedRowId] = useState<string | undefined>(undefined);
    const onToggleQuickEdit = useCallback(
        (rowId: string) => setExpandedRowId((current) => (current === rowId ? undefined : rowId)),
        [],
    );
    const onOpenDetail = useCallback((row: AdminProduct) => router.push(`/products/${row.id}` as never), [router]);

    /** The per-row removal confirmation lives at list level so it outlives the row it was opened from. */
    const [removing, setRemoving] = useState<RemoveProductTarget | null>(null);

    /** A taxonomy chip click opens the editable detail as a stacked `?sheets=taxonomy.detail~<kind>:<id>` layer. */
    const { openRoot: openTaxonomyRoot } = taxonomyDetailSheet.useSheet();
    const onOpenTaxonomy = useCallback(
        (kind: TaxonomyKind, term: TaxonomyRef) => openTaxonomyRoot(taxonomyTargetToEntity({ kind, id: term.id })),
        [openTaxonomyRoot],
    );

    const onHideColumn = useCallback(
        (id: string) => ui.setColumnVisibility({ ...ui.columnVisibility, [id]: false }),
        [ui.setColumnVisibility, ui.columnVisibility],
    );

    const columns: ColumnDef<AdminProduct>[] = useMemo(
        () =>
            buildProductColumns({
                locale,
                sort,
                onSort: setSort,
                onHideColumn,
                onToggleQuickEdit,
                onOpenDetail,
                onRequestRemove: setRemoving,
                onOpenTaxonomy,
                lowStockThreshold: LOW_STOCK_THRESHOLD,
                t,
                statusT,
                stockT,
                sortLabels: { asc: t("sortAsc"), desc: t("sortDesc"), hide: t("hideColumn") },
            }),
        [locale, onHideColumn, onOpenDetail, onOpenTaxonomy, onToggleQuickEdit, statusT, stockT, t, sort, setSort],
    );

    const onQuickEditCard = useCallback((product: AdminProduct) => onToggleQuickEdit(String(product.id)), [onToggleQuickEdit]);
    const renderCard = useCallback(
        (row: Row<AdminProduct>) => (
            <ProductCard
                row={row.original}
                isFavorite={row.original.isFavorite}
                locale={locale}
                onQuickEdit={onQuickEditCard}
                onOpenDetail={onOpenDetail}
            />
        ),
        [locale, onQuickEditCard, onOpenDetail],
    );

    const columnVisibilityItems = useMemo(
        () =>
            columns
                .filter(
                    (col): col is typeof col & { id: string } =>
                        typeof col.id === "string" && col.id !== "select" && col.id !== "actions",
                )
                .map((col) => ({
                    id: col.id,
                    label: t(`columns.${col.id}` as never),
                    canHide: col.enableHiding !== false,
                })),
        [columns, t],
    );

    const onTabChange = useCallback(
        (value: string) => {
            if (!TAB_VALUES.includes(value)) return;
            /** `status` + `only_trashed` must move together — one `setExtras` write, never two
             *  chained setters (each captures the same stale snapshot and the writes race). */
            if (value === TRASH_TAB) {
                tv.setExtras({ status: "", only_trashed: true });
                return;
            }
            tv.setExtras({ status: value === "any" ? "" : value, only_trashed: false });
        },
        [tv],
    );

    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const [trashConfirmOpen, setTrashConfirmOpen] = useState(false);
    const { mutate: duplicateProduct, isPending: isDuplicating } = useDuplicateProduct();
    const trashMutation = useTrashProducts();

    /** Row keys on the focused grid row: `d` duplicates; `q` is a silent alias of the grid's `e` (Quick Edit). */
    const rowShortcuts = useMemo(
        () => ({
            q: (row: AdminProduct) => onToggleQuickEdit(String(row.id)),
            d: (row: AdminProduct) => {
                if (onlyTrashed || isDuplicating) return;
                duplicateProduct(
                    { id: row.id },
                    {
                        onSuccess: () => toast.add({ title: t("bulkDuplicated"), timeout: 2500, data: { tone: "success" } }),
                        onError: () => toast.add({ title: t("bulkFailed"), timeout: 4000, data: { tone: "error" } }),
                    },
                );
            },
        }),
        [onToggleQuickEdit, onlyTrashed, isDuplicating, duplicateProduct, t],
    );

    const trashSelected = async () => {
        const ids = Array.from(selection.selectedIds, Number).filter((n) => Number.isFinite(n));
        try {
            await trashMutation.mutateAsync({ ids });
            toast.add({ title: t("bulkTrashed"), timeout: 2500, data: { tone: "success" } });
            selection.setSelected(new Set<string>());
        } catch (error) {
            toast.add({ title: t("bulkFailed"), timeout: 4000, data: { tone: "error" } });
            throw error;
        }
    };

    useProductsListShortcuts({
        onSelectAll: () => selection.setSelected(new Set(rows.map((row) => String(row.id)))),
        onDeleteSelected: () => {
            if (!onlyTrashed && selection.selectedIds.size > 0) setTrashConfirmOpen(true);
        },
        onFocusSearch: () => {
            const el = document.querySelector<HTMLInputElement>('input[type="search"], input[placeholder]');
            el?.focus();
        },
        onNew: () => router.push("/products/new" as never),
        onRefresh: () => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "products", "list"] });
            void queryClient.invalidateQueries({ queryKey: ["admin", "product-counts"] });
        },
        onOpenShortcuts: () => setShortcutsOpen(true),
        onClearSelection: () => selection.setSelected(new Set<string>()),
    });

    const shortcutGroups = useMemo(() => {
        const shortcutT = (key: string): string => t(`shortcuts.${key}` as never);
        return [
            {
                title: shortcutT("page"),
                items: [
                    { label: shortcutT("search"), keys: ["/"] },
                    { label: shortcutT("new"), keys: ["N"] },
                    { label: shortcutT("refresh"), keys: ["R"] },
                    { label: shortcutT("open"), keys: ["?"] },
                ],
            },
            {
                title: shortcutT("navigate"),
                items: [
                    { label: shortcutT("nextRow"), keys: ["J"] },
                    { label: shortcutT("previousRow"), keys: ["K"] },
                    { label: shortcutT("openRow"), keys: ["Enter"] },
                ],
            },
            {
                title: t("rowActionsLabel"),
                items: [
                    { label: shortcutT("quickEdit"), keys: ["E"] },
                    { label: shortcutT("duplicate"), keys: ["D"] },
                    { label: shortcutT("toggleSelect"), keys: ["X"] },
                ],
            },
            {
                title: shortcutT("selection"),
                items: [
                    { label: shortcutT("selectAll"), keys: ["Shift", "A"] },
                    { label: shortcutT("trash"), keys: ["Del"] },
                    { label: shortcutT("clearSelection"), keys: ["Esc"] },
                ],
            },
        ];
    }, [t]);

    const headerSubtitle =
        data === undefined ? t("loadingTotal") : t("totalProducts", { count: formatNumber(meta.total, locale) });

    const hasNoFiltersOrSearch = !hasActiveFilters && !onlyTrashed;
    const showOnboardingHint = hasNoFiltersOrSearch && !isPending && !isError && rows.length === 0;

    return (
        <section className="flex flex-col gap-6">
            <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h1 className="font-semibold text-2xl tracking-tight">{t("title")}</h1>
                    <p className="text-muted-foreground text-sm">{headerSubtitle}</p>
                </div>
                <div className="flex items-center gap-2">
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={(props) => (
                                <Button {...props} variant="outline">
                                    {t("secondaryActions")}
                                </Button>
                            )}
                        />
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => router.push("/products/import" as never)}>
                                <Upload className="size-3.5" aria-hidden="true" />
                                {t("import")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => router.push("/products/export" as never)}>
                                <Download className="size-3.5" aria-hidden="true" />
                                {t("export")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button onClick={() => router.push("/products/new" as never)}>
                        <Plus className="size-4" aria-hidden="true" />
                        {t("addProduct")}
                    </Button>
                </div>
            </header>

            {/**
             * Line-variant tabs with always-on full-width bottom border + animated primary
             * underline that slides between active selections. Each tab label inlines the
             * parenthetical count exactly like the Positions / Open Orders bar in the reference.
             */}
            <div className={tabStripClass}>
                <Tabs value={activeTab} onValueChange={onTabChange} variant="line" aria-label={t("title")}>
                    <TabsList className={tabStripListClass}>
                        {STATUS_TABS.map((value) => {
                            const count = statusCounts?.[value];
                            const label = value === "any" ? t("status.any") : statusT(value as ProductStatus);
                            return (
                                <TabsTrigger key={value} value={value} className="px-0">
                                    <span>{label}</span>
                                    {count !== undefined && (
                                        <span className="ms-1 text-muted-foreground/80 tabular-nums">
                                            ({formatNumber(count, locale)})
                                        </span>
                                    )}
                                </TabsTrigger>
                            );
                        })}
                        <TabsTrigger value={TRASH_TAB} className="px-0">
                            <span>{t("status.trash")}</span>
                            {statusCounts?.trash !== undefined && (
                                <span className="ms-1 text-muted-foreground/80 tabular-nums">
                                    ({formatNumber(statusCounts.trash, locale)})
                                </span>
                            )}
                        </TabsTrigger>
                    </TabsList>
                </Tabs>
            </div>

            {showOnboardingHint && (
                <OnboardingHint
                    id="products.list.empty"
                    icon={PackagePlus}
                    title={t("emptyHint.title")}
                    description={t("emptyHint.description")}
                    cta={{ label: t("emptyHint.cta"), onClick: () => router.push("/products/new" as never) }}
                    variant="card"
                />
            )}

            <DataTable<AdminProduct>
                caption={t("title")}
                data={rows}
                columns={columns}
                getRowId={getProductRowId}
                meta={meta}
                limitOptions={[10, 20, 50, 100]}
                onPageChange={tv.setPage}
                onLimitChange={tv.setLimit}
                sort={sort}
                onSortChange={setSort}
                selectedIds={selection.selectedIds}
                onSelectedIdsChange={selection.setSelected}
                columnVisibility={ui.columnVisibility}
                onColumnVisibilityChange={ui.setColumnVisibility}
                columnOrder={ui.columnOrder}
                onColumnOrderChange={ui.setColumnOrder}
                columnSizing={ui.columnSizing}
                onColumnSizingChange={ui.setColumnSizing}
                density={ui.density}
                isLoading={isPending}
                isError={isError}
                onRetry={() => refetch()}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={clearAllFilters}
                activeFilterChips={buildFilterChips({
                    q: tv.q,
                    onQChange: tv.setQ,
                    facets,
                    facetValues,
                    onFacetValuesChange: setFacetValues,
                    toggles,
                    toggleValues,
                    onToggleChange: setToggleValue,
                })}
                viewKey={`${tv.q}|${status}|${JSON.stringify(tv.query)}`}
                onRowOpen={onOpenDetail}
                rowShortcuts={rowShortcuts}
                expandedRowId={expandedRowId}
                onExpandedRowIdChange={setExpandedRowId}
                renderSubComponent={(row: Row<AdminProduct>) => (
                    <QuickEditPanel product={row.original} onClose={() => setExpandedRowId(undefined)} />
                )}
                renderCard={renderCard}
                toolbar={
                    <div className="flex flex-col gap-2">
                        <DataTableToolbar
                            searchPlaceholder={t("searchPlaceholder")}
                            q={tv.q}
                            onQChange={tv.setQ}
                            facets={facets}
                            facetValues={facetValues}
                            onFacetValuesChange={setFacetValues}
                            toggles={toggles}
                            toggleValues={toggleValues}
                            onToggleChange={setToggleValue}
                            hasActiveFilters={hasActiveFilters}
                            onClearAll={clearAllFilters}
                            onRefresh={() => {
                                void queryClient.invalidateQueries({ queryKey: ["admin", "products", "list"] });
                            }}
                            labels={{
                                clearAll: t("clearAll"),
                                refresh: t("refresh"),
                                selectedCount: (n) => formatNumber(n, locale),
                                clearFilter: t("clearFilter"),
                            }}
                            filterPanel={filterPanelLabels}
                            rightSlot={
                                <DataTableViewOptions
                                    columns={columnVisibilityItems}
                                    visibility={ui.columnVisibility}
                                    onVisibilityChange={ui.setColumnVisibility}
                                    density={ui.density}
                                    onDensityChange={ui.setDensity}
                                    columnOrder={ui.columnOrder}
                                    onColumnOrderChange={ui.setColumnOrder}
                                    pinnedIds={ui.pinnedIds}
                                    onReset={ui.reset}
                                    labels={{
                                        trigger: t("viewOptions"),
                                        columnsHeading: t("columnsHeading"),
                                        densityHeading: t("densityHeading"),
                                        density: {
                                            comfortable: t("density.comfortable"),
                                            cozy: t("density.cozy"),
                                            compact: t("density.compact"),
                                        },
                                        reorderColumn: t("reorderColumn"),
                                    }}
                                />
                            }
                        />
                    </div>
                }
                labels={{
                    empty: { title: t("empty"), description: t("emptyDescription") },
                    filtered: { title: t("filteredEmpty"), description: t("filteredEmptyDescription") },
                    clearFiltersLabel: t("clearAll"),
                    errorTitle: t("loadError"),
                    errorRetry: t("retry"),
                    pagination: {
                        rowsPerPage: t("rowsPerPage"),
                        showing: (from, to, total) =>
                            t("showing", {
                                from: formatNumber(from, locale),
                                to: formatNumber(to, locale),
                                total: formatNumber(total, locale),
                            }),
                        selectedOf: (selected, total) =>
                            t("selectedOf", { selected: formatNumber(selected, locale), total: formatNumber(total, locale) }),
                        first: t("first"),
                        previous: t("previous"),
                        next: t("next"),
                        last: t("last"),
                        pageOf: (page, lastPage) =>
                            t("pageOf", { page: formatNumber(page, locale), lastPage: formatNumber(lastPage, locale) }),
                    },
                }}
                formatNumber={(value) => formatNumber(value, locale)}
                stickyColumns={ui.columnPinning}
                onColumnPinningChange={ui.setColumnPinning}
                skeletonColumnWidths={[2, 1, 2, 6, 3, 3, 3, 3, 2, 3, 1]}
                bulkActions={(bulk) => (
                    <BulkActions selectedIds={bulk.selectedIds} onClear={bulk.clearSelection} onTrashTab={onlyTrashed} />
                )}
            />

            <ConfirmDialog
                open={trashConfirmOpen}
                onOpenChange={setTrashConfirmOpen}
                title={t("bulkTrashTitle")}
                description={t("bulkTrashDescription", { count: selection.selectedIds.size })}
                confirmLabel={t("bulk.trash")}
                cancelLabel={t("cancel")}
                tone="danger"
                onConfirm={trashSelected}
            />
            <OverlayTarget target={removing}>
                {(target, { open }) => (
                    <RemoveProductDialog
                        open={open}
                        target={target}
                        onOpenChange={(next) => {
                            if (!next) setRemoving(null);
                        }}
                    />
                )}
            </OverlayTarget>
            <ShortcutsDialog
                open={shortcutsOpen}
                onOpenChange={setShortcutsOpen}
                title={t("shortcuts.title")}
                groups={shortcutGroups}
            />
        </section>
    );
}

/** Split a comma-joined facet extra (`"5,8"`) into the `string[]` shape the toolbar facets want. */
function csvToArray(value: string): string[] {
    return value.length > 0 ? value.split(",") : [];
}

interface ProductCardProps {
    row: AdminProduct;
    isFavorite: boolean;
    locale: Locale;
    onQuickEdit: (row: AdminProduct) => void;
    onOpenDetail: (row: AdminProduct) => void;
}

/**
 * Mobile card view — keeps the table headless when the viewport is too narrow for columns. Carries
 * the two facts an operator scans for on the go (price + stock) and pins the favourite marker to
 * the card's end corner. Memoised: DataTable re-invokes the card renderer on every commit (resize,
 * selection), and an unchanged product shouldn't re-run its formatters.
 */
const ProductCard = memo(function ProductCard({ row, isFavorite, locale, onQuickEdit, onOpenDetail }: ProductCardProps) {
    const t = useTranslations("Products.list");
    const stockT = useTranslations("StockStatus");
    const statusT = useTranslations("ProductStatus");
    const name = row.name[locale] || `#${row.id}`;
    return (
        <article className="flex items-start gap-3">
            {row.imageUrl !== null ? (
                // oxlint-disable-next-line nextjs/no-img-element -- mock CDN
                <img src={row.imageUrl} alt={name} className="size-12 rounded-md object-cover" loading="lazy" />
            ) : (
                <div className="size-12 shrink-0 rounded-md bg-muted" aria-hidden="true" />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <button
                    type="button"
                    onClick={() => onOpenDetail(row)}
                    dir="auto"
                    title={name}
                    className="truncate text-start font-medium text-foreground hover:underline"
                >
                    {name}
                </button>
                <div className="flex min-w-0 items-center gap-2">
                    <StatusBadge tone={productStatusTone[row.status]}>{statusT(row.status)}</StatusBadge>
                    <p className="min-w-0 truncate font-mono text-muted-foreground text-xs" dir="ltr">
                        {row.sku || "—"}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-foreground tabular-nums">
                        {formatMoney(row.salePrice ?? row.regularPrice, locale)}
                    </span>
                    <StockCell
                        quantity={row.stockQuantity}
                        stockStatus={row.stockStatus}
                        lowStock={row.lowStock}
                        lowStockThreshold={LOW_STOCK_THRESHOLD}
                        locale={locale}
                        stockT={stockT}
                        t={t}
                    />
                </div>
            </div>
            <div className="flex shrink-0 flex-col items-center gap-1">
                <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t("actions.quickEdit")}
                    title={t("actions.quickEdit")}
                    onClick={() => onQuickEdit(row)}
                >
                    <FilePen className="size-4" aria-hidden="true" />
                </IconButton>
                {isFavorite ? <Star className="size-4 fill-warning text-warning" aria-label={t("columns.favorite")} /> : null}
            </div>
        </article>
    );
});
