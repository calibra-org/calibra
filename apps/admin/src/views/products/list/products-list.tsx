"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { parseAsBoolean, parseAsString } from "nuqs";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CountTabs } from "#/components/CountTabs";
import { ListScopeBar, ScopeMedia } from "#/components/list-scope/list-scope-bar";
import { type TaxonomyScopeKind, useTaxonomyScopeRecord } from "#/components/list-scope/scope-records";
import { PageHeader } from "#/components/PageHeader";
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
import { DataGridCellImage, DataGridCellMoney } from "#/components/ui/data-grid/cells";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { toast } from "#/components/ui/toast";
import { ChevronDown, Download, FilePen, FolderTree, Plus, Star, Tag, Upload } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useDuplicateProduct, useTrashProducts } from "#/lib/products/mutations";
import { type StockLevel, useProductCountsByStatus, useProductsList } from "#/lib/products/queries";
import { routes } from "#/lib/routes";
import { type FacetColumnMap, useListSort, useFacetValuesFromQuery, useSetFacetValue, useTableView } from "#/lib/table-view";
import type { AdminProduct, ProductStatus, TaxonomyKind, TaxonomyRef } from "#/lib/types";

import { taxonomyDetailSheet } from "../_taxonomy-shared/taxonomy-detail-sheet-definition";
import { taxonomyTargetToEntity } from "../_taxonomy-shared/taxonomy-entity";

import { BulkActions } from "./bulk-actions";
import { buildProductColumns, productStatusTone, StockCell } from "./columns";
import { useProductFilters } from "./filters";
import { QuickEditSheet } from "./quick-edit/quick-edit-sheet";
import { RemoveProductDialog, type RemoveProductTarget } from "./remove-product-dialog";
import { useProductsListShortcuts } from "./shortcuts";

const TABLE_ID = "products.list";
const STATUS_TABS: (ProductStatus | "any")[] = ["any", "publish", "draft", "pending"];
const TRASH_TAB = "trash" as const;
const TAB_VALUES: readonly string[] = [...STATUS_TABS, TRASH_TAB];
type TabValue = ProductStatus | "any" | typeof TRASH_TAB;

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
 * `catalog_visibility` column. Every other facet (`stock_status`, the low-stock toggle's
 * `stock_level=low`, pivots) is a
 * bespoke extra the runtime can't model as a column WHERE.
 */
const FACET_COLUMN_MAP: FacetColumnMap = {
    type: { field: "type", op: "in" },
    visibility: { field: "catalog_visibility", op: "in" },
};

/** The workbench each term kind lives in (also its list endpoint). */
const SCOPE_ENDPOINT: Record<"category" | "brand" | "tag", TaxonomyScopeKind> = {
    category: "categories",
    brand: "brands",
    tag: "tags",
};

/** The workbench page each term kind is edited on. */
const SCOPE_WORKBENCH = {
    category: routes.products.categories,
    brand: routes.products.brands,
    tag: routes.products.tags,
} as const;

/** The term the list is scoped to: the first of category / brand / tag that names exactly one id. */
function productListScope(extras: { category: string; brand: string; tag: string }): {
    kind: "category" | "brand" | "tag";
    id: number;
} | null {
    for (const kind of ["category", "brand", "tag"] as const) {
        const ids = extras[kind].split(",").filter((part) => part.length > 0);
        const id = Number(ids[0]);
        if (ids.length === 1 && Number.isSafeInteger(id) && id > 0) return { kind, id };
    }
    return null;
}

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
            visibility: false,
            brand: false,
            categories: false,
        },
        /**
         * Pin select / favorite / name (with its thumbnail) to the inline-start edge so the operator's primary
         * anchors (selection + the product itself) stay visible while the row scrolls
         * horizontally. Operators can re-pin from the header menu; this is the default.
         */
        defaultPinning: { start: ["select", "favorite", "name"], end: ["actions"] },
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
            category: csvToArray(tv.category),
            brand: csvToArray(tv.brand),
            tag: csvToArray(tv.tag),
        }),
        [columnFacetValues, tv.stock_status, tv.category, tv.brand, tv.tag],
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
        () => ({
            fav: tv.favorites,
            onSale: tv.on_sale,
            featured: featuredActive,
            hasImage: tv.has_image,
            lowStock: tv.stock_level === "low",
        }),
        [tv.favorites, tv.on_sale, featuredActive, tv.has_image, tv.stock_level],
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
                case "lowStock":
                    tv.setStock_level(value ? "low" : "");
                    break;
            }
        },
        [tv],
    );

    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/products");

    /**
     * One category's, brand's or tag's products (the taxonomy inspectors' product count links here
     * with `?category=<id>`): an extra naming exactly one term is the list's scope, shown by the scope
     * bar and never as a facet chip. Two or more terms stay an ordinary facet selection.
     */
    const scope = productListScope({ category: tv.category, brand: tv.brand, tag: tv.tag });
    const scopeRecord = useTaxonomyScopeRecord(SCOPE_ENDPOINT[scope?.kind ?? "category"], scope?.id ?? null);
    const clearScope = useCallback(() => {
        if (scope === null) return;
        if (scope.kind === "category") tv.setCategory("");
        else if (scope.kind === "brand") tv.setBrand("");
        else tv.setTag("");
    }, [scope, tv]);

    /** The tab counts follow the scope, so «همه» counts this category's products, not the shop's. */
    const { data: statusCounts } = useProductCountsByStatus({
        category: scope?.kind === "category" ? tv.category : undefined,
        brand: scope?.kind === "brand" ? tv.brand : undefined,
        tag: scope?.kind === "tag" ? tv.tag : undefined,
    });

    const { data, isPending, isPlaceholderData, isError, refetch } = useProductsList({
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
        include: "facet_counts",
        facets: "stock_status",
    });
    const { facets, toggles } = useProductFilters(data?.facets?.stock_status);

    const rows = data?.data ?? [];
    const meta = data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };

    /** The trash tab with nothing else narrowing it: an empty one is good news, not "no results". */
    const trashOnly =
        tv.only_trashed &&
        tv.q.length === 0 &&
        tv.query.filter.length === 0 &&
        tv.stock_status.length === 0 &&
        tv.stock_level.length === 0 &&
        tv.category.length === 0 &&
        tv.brand.length === 0 &&
        tv.tag.length === 0 &&
        !tv.favorites &&
        !tv.on_sale &&
        !tv.has_image;

    /** A term scope is not a filter: an empty category says so instead of "nothing matched". */
    const hasActiveFilters = useMemo(
        () =>
            tv.q.length > 0 ||
            tv.query.filter.length > 0 ||
            tv.stock_status.length > 0 ||
            tv.stock_level.length > 0 ||
            (tv.category.length > 0 && scope?.kind !== "category") ||
            (tv.brand.length > 0 && scope?.kind !== "brand") ||
            (tv.tag.length > 0 && scope?.kind !== "tag") ||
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
            scope?.kind,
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
            /** The term scope stays: leaving it is the scope bar's «نمایش همه». */
            category: scope?.kind === "category" ? tv.category : "",
            brand: scope?.kind === "brand" ? tv.brand : "",
            tag: scope?.kind === "tag" ? tv.tag : "",
            favorites: false,
            on_sale: false,
            has_image: false,
        });
    }, [tv, scope?.kind]);

    /**
     * The product open in the quick edit sheet: a snapshot taken when it opens, so a refetch that
     * moves or drops the row never yanks the form away mid-edit. The grid marks its row through
     * `expandedRowId` (no sub-row renderer, so the row stays a row), and every way in (the row's
     * quick action, the menu, `e` / `q`, the phone card) goes through {@link onToggleQuickEdit}.
     */
    const [quickEdit, setQuickEdit] = useState<AdminProduct | null>(null);
    const rowsRef = useRef<AdminProduct[]>(rows);
    useEffect(() => {
        rowsRef.current = rows;
    });
    const onToggleQuickEdit = useCallback(
        (rowId: string) =>
            setQuickEdit((current) =>
                current !== null && String(current.id) === rowId
                    ? null
                    : (rowsRef.current.find((product) => String(product.id) === rowId) ?? null),
            ),
        [],
    );
    const onQuickEditRowChange = useCallback(
        (rowId: string | undefined) => (rowId === undefined ? setQuickEdit(null) : onToggleQuickEdit(rowId)),
        [onToggleQuickEdit],
    );
    const onOpenDetail = useCallback(
        (row: AdminProduct) => router.push(routes.products.detail.generate({ id: row.id }) as never),
        [router],
    );

    /** The per-row removal confirmation lives at list level so it outlives the row it was opened from. */
    const [removing, setRemoving] = useState<RemoveProductTarget | null>(null);

    /** A taxonomy chip click opens the editable detail as a stacked `?sheets=taxonomy.detail~<kind>:<id>` layer. */
    const { openRoot: openTaxonomyRoot } = taxonomyDetailSheet.useSheet();
    const onOpenTaxonomy = useCallback(
        (kind: TaxonomyKind, term: TaxonomyRef) => openTaxonomyRoot(taxonomyTargetToEntity({ kind, id: term.id })),
        [openTaxonomyRoot],
    );
    /** A term picked in a list cell's hover card narrows the grid to it (the toolbar facet shows it). */
    const onFilterTaxonomy = useCallback(
        (kind: TaxonomyKind, term: TaxonomyRef) => setFacetValues(kind, [String(term.id)]),
        [setFacetValues],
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
                onFilterTaxonomy,
                t,
                statusT,
                stockT,
                sortLabels: { asc: t("sortAsc"), desc: t("sortDesc"), hide: t("hideColumn") },
            }),
        [
            locale,
            onHideColumn,
            onOpenDetail,
            onOpenTaxonomy,
            onFilterTaxonomy,
            onToggleQuickEdit,
            statusT,
            stockT,
            t,
            sort,
            setSort,
        ],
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
        onNew: () => router.push(routes.products.create.generate() as never),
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
                    { label: shortcutT("selectAll"), keys: ["Shift+A"] },
                    { label: shortcutT("trash"), keys: ["Del"] },
                    { label: shortcutT("clearSelection"), keys: ["Esc"] },
                ],
            },
        ];
    }, [t]);

    const headerSubtitle =
        data === undefined ? t("loadingTotal") : t("totalProducts", { count: formatNumber(meta.total, locale) });

    const chipFacets = useMemo(
        () => (scope === null ? facets : facets.filter((facet) => facet.paramKey !== scope.kind)),
        [facets, scope],
    );
    const filterChips = useMemo(
        () =>
            buildFilterChips({
                q: tv.q,
                onQChange: tv.setQ,
                facets: chipFacets,
                facetValues,
                onFacetValuesChange: setFacetValues,
                toggles,
                toggleValues,
                onToggleChange: setToggleValue,
            }),
        [tv.q, tv.setQ, chipFacets, facetValues, setFacetValues, toggles, toggleValues, setToggleValue],
    );
    /** The term's own page: its workbench with the term's detail sheet open. */
    const scopeHref =
        scope === null
            ? undefined
            : SCOPE_WORKBENCH[scope.kind].generate(undefined, {
                  sheets: [{ sheet: "taxonomy.detail", entity: `${scope.kind}:${scope.id}` }],
              });
    const scopedEmpty = scope !== null && !hasActiveFilters;
    const productsEmptyCopy = () => {
        if (onlyTrashed) return { title: t("trashEmpty"), description: t("trashEmptyDescription") };
        if (scopedEmpty && scope !== null) {
            return { title: t(`scope.${scope.kind}.emptyTitle`), description: t(`scope.${scope.kind}.emptyDescription`) };
        }
        return { title: t("empty"), description: t("emptyDescription") };
    };
    const productsEmptyAction = () => {
        if (onlyTrashed) return undefined;
        if (scopedEmpty) return { label: t("scope.showAll"), onClick: clearScope };
        return { label: t("emptyCta"), href: routes.products.create.generate() };
    };
    const productsEmptySecondary = () => {
        if (onlyTrashed) return undefined;
        if (scopedEmpty && scope !== null && scopeHref !== undefined)
            return { label: t(`scope.${scope.kind}.back`), href: scopeHref };
        return { label: t("emptyImport"), href: routes.products.import.generate() };
    };

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={scope === null ? t("title") : t(`scope.${scope.kind}.title`)}
                subtitle={headerSubtitle}
                actions={
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={(props) => (
                                <Button {...props} variant="outline" size="sm">
                                    {t("secondaryActions")}
                                    <ChevronDown aria-hidden="true" />
                                </Button>
                            )}
                        />
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => router.push(routes.products.import.generate() as never)}>
                                <Upload aria-hidden="true" />
                                {t("import")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => router.push(routes.products.export.generate() as never)}>
                                <Download aria-hidden="true" />
                                {t("export")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                }
                primaryAction={
                    <Button variant="primary" size="sm" onClick={() => router.push(routes.products.create.generate() as never)}>
                        <Plus aria-hidden="true" />
                        {t("addProduct")}
                    </Button>
                }
            />

            {scope === null ? null : (
                <ListScopeBar
                    label={t(`scope.${scope.kind}.kind`)}
                    name={scopeRecord?.name}
                    href={scopeHref}
                    hrefLabel={scopeRecord === undefined ? undefined : t(`scope.${scope.kind}.open`, { name: scopeRecord.name })}
                    media={<ScopeMedia src={scopeRecord?.image} icon={scope.kind === "category" ? <FolderTree /> : <Tag />} />}
                    summary={
                        statusCounts?.any === undefined
                            ? undefined
                            : t("totalProducts", { count: formatNumber(statusCounts.any, locale) })
                    }
                    clearLabel={t("scope.showAll")}
                    onClear={clearScope}
                />
            )}

            {/** Line-variant status tabs (spec §6.2): one underline style everywhere, faint counts with no parentheses. */}
            <CountTabs
                aria-label={t("title")}
                value={activeTab}
                onChange={onTabChange}
                locale={locale}
                tabs={[
                    ...STATUS_TABS.map((value) => ({
                        key: value,
                        label: value === "any" ? t("status.any") : statusT(value as ProductStatus),
                        count: statusCounts?.[value],
                    })),
                    { key: TRASH_TAB, label: t("status.trash"), count: statusCounts?.trash },
                ]}
            />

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
                isRefetching={isPlaceholderData}
                isError={isError}
                onRetry={() => refetch()}
                hasActiveFilters={hasActiveFilters && !trashOnly}
                onClearFilters={clearAllFilters}
                emptyIllustration="products"
                emptyAllClear={trashOnly}
                emptyAction={productsEmptyAction()}
                emptySecondaryAction={productsEmptySecondary()}
                activeFilterChips={[
                    ...(status === "any" ? [] : [{ key: "status", label: statusT(status), onRemove: () => onTabChange("any") }]),
                    ...filterChips,
                ]}
                viewKey={`${tv.q}|${status}|${JSON.stringify(tv.query)}`}
                onRowOpen={onOpenDetail}
                rowShortcuts={rowShortcuts}
                expandedRowId={quickEdit === null ? undefined : String(quickEdit.id)}
                onExpandedRowIdChange={onQuickEditRowChange}
                renderCard={renderCard}
                toolbar={
                    <div className="flex flex-col gap-2">
                        <DataTableToolbar
                            searchPlaceholder={t("searchPlaceholder")}
                            q={tv.q}
                            onQChange={tv.setQ}
                            facets={chipFacets}
                            facetValues={facetValues}
                            onFacetValuesChange={setFacetValues}
                            toggles={toggles}
                            toggleValues={toggleValues}
                            onToggleChange={setToggleValue}
                            hasActiveFilters={hasActiveFilters}
                            onClearAll={clearAllFilters}
                            chips={filterChips}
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
                    empty: productsEmptyCopy(),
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
            <OverlayTarget target={quickEdit} identity={(product) => product.id}>
                {(product, { open }) => <QuickEditSheet open={open} product={product} onClose={() => setQuickEdit(null)} />}
            </OverlayTarget>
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
        </FillPage>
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
            <DataGridCellImage src={row.imageUrl} alt={name} size={10} />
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
                    {row.sku ? (
                        <bdi dir="ltr" className="min-w-0 truncate text-meta text-muted-foreground">
                            {row.sku}
                        </bdi>
                    ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-meta">
                    <DataGridCellMoney value={row.salePrice ?? row.regularPrice} locale={locale} />
                    <StockCell
                        quantity={row.stockQuantity}
                        stockStatus={row.stockStatus}
                        lowStock={row.lowStock}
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
                {isFavorite ? <Star className="size-4 fill-star text-star" aria-label={t("columns.favorite")} /> : null}
            </div>
        </article>
    );
});
