"use client";

import type { Locale } from "@raayti/shared/i18n";
import type { useTranslations } from "next-intl";

type TFunction = ReturnType<typeof useTranslations>;

import type { StatusTone } from "#/components/StatusBadge";
import { Badge } from "#/components/ui/badge";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef, DataTableColumnHeader, type SortState } from "#/components/ui/data-grid";
import {
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellEmpty,
    DataGridCellImage,
    DataGridCellMoney,
    DataGridCellStatus,
    SECONDARY_LINE_CLASS,
    useCopyToClipboard,
} from "#/components/ui/data-grid/cells";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "#/components/ui/hover-card";
import { Eye, EyeOff } from "#/icons";
import { formatDate, formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useBulkUpdateProducts } from "#/lib/products/mutations";
import type { AdminProduct, ProductStatus, StockStatus, TaxonomyKind, TaxonomyRef } from "#/lib/types";
import { cn } from "#/lib/utils";

import { FavoriteToggle } from "./favorite-toggle";
import type { RemoveProductTarget } from "./remove-product-dialog";
import { RowActions } from "./row-actions";

export const productStatusTone: Record<ProductStatus, StatusTone> = {
    publish: "success",
    draft: "neutral",
    pending: "warning",
    private: "info",
};

/** Stock states that need the owner's attention, as an attention-pill tone; "in stock" renders as plain text. */
const STOCK_ATTENTION_TONE: Partial<Record<StockStatus, "warning" | "danger">> = {
    outofstock: "danger",
    onbackorder: "warning",
};

interface ColumnContext {
    locale: Locale;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    /** Called when the row should toggle its inline Quick Edit. Receives the TanStack row id. */
    onToggleQuickEdit: (rowId: string) => void;
    onOpenDetail: (row: AdminProduct) => void;
    onRequestRemove: (target: RemoveProductTarget) => void;
    /** Opens the editable taxonomy detail sheet for a clicked category/tag/brand chip. */
    onOpenTaxonomy: (kind: TaxonomyKind, term: TaxonomyRef) => void;
    t: TFunction;
    statusT: TFunction;
    stockT: TFunction;
    sortLabels: { asc: string; desc: string; hide: string };
}

/**
 * Builds the table's `ColumnDef[]`. Lives in its own module so the page composition stays
 * readable and Storybook-ish smoke tests can mount the columns in isolation.
 */
export function buildProductColumns(ctx: ColumnContext): ColumnDef<AdminProduct>[] {
    const sortableHeader = (columnId: string, title: string, className?: string) => () => (
        <DataTableColumnHeader
            columnId={columnId}
            title={title}
            sort={ctx.sort}
            onSort={ctx.onSort}
            onHide={() => ctx.onHideColumn(columnId)}
            labels={ctx.sortLabels}
            className={className}
        />
    );

    return [
        {
            id: "select",
            meta: { headerClassName: "!px-2", cellClassName: "!px-2" },
            header: ({ table }) => {
                const all = table.getIsAllRowsSelected();
                const some = table.getIsSomeRowsSelected();
                return (
                    <Checkbox
                        checked={all}
                        indeterminate={!all && some}
                        onCheckedChange={(value) => table.toggleAllRowsSelected(value === true)}
                        aria-label={ctx.t("selectAll")}
                    />
                );
            },
            cell: ({ row }) => (
                <Checkbox
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(value === true)}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={ctx.t("selectRow")}
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 44,
            minSize: 44,
        },
        {
            id: "favorite",
            meta: { headerClassName: "!px-2", cellClassName: "!px-2" },
            header: () => (
                <span className="sr-only" aria-hidden="true">
                    {ctx.t("columns.favorite")}
                </span>
            ),
            cell: ({ row }) => <FavoriteToggle productId={row.original.id} initialIsFavorite={row.original.isFavorite} />,
            enableSorting: false,
            size: 48,
            minSize: 48,
        },
        {
            id: "name",
            header: sortableHeader("name", ctx.t("columns.name")),
            /** The thumbnail, then the name over its SKU; on row hover the SKU line swaps to the row's quick actions. */
            meta: { lines: 2 },
            size: 320,
            cell: ({ row }) => <ProductNameCell product={row.original} ctx={ctx} />,
            enableSorting: true,
        },
        {
            id: "price",
            header: sortableHeader("price", ctx.t("columns.price")),
            /** The selling price; on sale, the struck regular price and the discount sit under it. */
            meta: { cellClassName: "text-start", lines: 2 },
            cell: ({ row }) => {
                const product = row.original;
                return (
                    <DataGridCellMoney
                        value={product.salePrice ?? product.regularPrice}
                        compareAt={product.salePrice === null ? null : product.regularPrice}
                        locale={ctx.locale}
                    />
                );
            },
            /** Fits an 8-digit toman amount ("10,933,730 Toman") with the cell padding on both sides. */
            size: 170,
            minSize: 160,
        },
        {
            id: "stock",
            header: sortableHeader("stock", ctx.t("columns.stock")),
            meta: { cellClassName: "text-start" },
            cell: ({ row }) => (
                <StockCell
                    quantity={row.original.stockQuantity}
                    stockStatus={row.original.stockStatus}
                    lowStock={row.original.lowStock}
                    locale={ctx.locale}
                    stockT={ctx.stockT}
                    t={ctx.t}
                />
            ),
            size: 130,
        },
        {
            id: "visibility",
            header: () => (
                <DataTableColumnHeader
                    columnId="visibility"
                    title={ctx.t("columns.visibility")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    onHide={() => ctx.onHideColumn("visibility")}
                    labels={ctx.sortLabels}
                />
            ),
            cell: ({ row }) => <VisibilityCell productId={row.original.id} value={row.original.catalogVisibility} t={ctx.t} />,
            enableSorting: false,
            size: 110,
        },
        {
            id: "salePeriod",
            header: () => (
                <DataTableColumnHeader
                    columnId="salePeriod"
                    title={ctx.t("columns.salePeriod")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    onHide={() => ctx.onHideColumn("salePeriod")}
                    labels={ctx.sortLabels}
                />
            ),
            cell: ({ row }) => (
                <SalePeriodCell from={row.original.saleStartsAt} to={row.original.saleEndsAt} locale={ctx.locale} />
            ),
            enableSorting: false,
            size: 230,
        },
        {
            id: "inventory",
            header: () => (
                <DataTableColumnHeader
                    columnId="inventory"
                    title={ctx.t("columns.inventory")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    onHide={() => ctx.onHideColumn("inventory")}
                    labels={ctx.sortLabels}
                />
            ),
            cell: ({ row }) => <DataGridCellCount value={row.original.stockQuantity} locale={ctx.locale} emphasis={false} />,
            enableSorting: false,
            size: 100,
        },
        {
            id: "createdAt",
            header: sortableHeader("created_at", ctx.t("columns.createdAt")),
            cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={ctx.locale} />,
            size: 140,
        },
        {
            id: "categories",
            header: () => (
                <DataTableColumnHeader
                    columnId="categories"
                    title={ctx.t("columns.categories")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            cell: ({ row }) => (
                <TaxonomyChips terms={row.original.categories} kind="category" onOpen={ctx.onOpenTaxonomy} t={ctx.t} />
            ),
            enableSorting: false,
            size: 180,
        },
        {
            id: "tags",
            header: () => (
                <DataTableColumnHeader
                    columnId="tags"
                    title={ctx.t("columns.tags")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            cell: ({ row }) => <TaxonomyChips terms={row.original.tags} kind="tag" onOpen={ctx.onOpenTaxonomy} t={ctx.t} />,
            enableSorting: false,
            size: 200,
        },
        {
            id: "brand",
            header: () => (
                <DataTableColumnHeader
                    columnId="brand"
                    title={ctx.t("columns.brand")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            cell: ({ row }) => <TaxonomyChips terms={row.original.brands} kind="brand" onOpen={ctx.onOpenTaxonomy} t={ctx.t} />,
            enableSorting: false,
            size: 130,
        },
        {
            id: "date",
            header: sortableHeader("date", ctx.t("columns.date")),
            /** The status pill over when the product last changed (relative, full date on hover). */
            meta: { lines: 2 },
            cell: ({ row }) => {
                const product = row.original;
                return (
                    <span className="flex min-w-0 flex-col items-start gap-0.5">
                        <DataGridCellStatus tone={productStatusTone[product.status]}>
                            {ctx.statusT(product.status)}
                        </DataGridCellStatus>
                        <time
                            dateTime={product.updatedAt}
                            title={formatDateTime(product.updatedAt, ctx.locale)}
                            className={cn(SECONDARY_LINE_CLASS, "max-w-full tabular-nums")}
                        >
                            {formatRelativeTime(product.updatedAt, ctx.locale)}
                        </time>
                    </span>
                );
            },
            size: 180,
        },
        {
            id: "views",
            header: sortableHeader("views", ctx.t("columns.views")),
            meta: { cellClassName: "text-end" },
            cell: () => <span className="text-muted-foreground text-meta">—</span>,
            size: 100,
        },
        {
            id: "actions",
            meta: { headerClassName: "!px-2", cellClassName: "!px-2" },
            header: () => (
                <span className="sr-only" aria-hidden="true">
                    {ctx.t("columns.actions")}
                </span>
            ),
            cell: ({ row }) => (
                <RowActions
                    product={row.original}
                    onQuickEdit={() => ctx.onToggleQuickEdit(row.id)}
                    onOpenDetail={() => ctx.onOpenDetail(row.original)}
                    onRequestRemove={(mode) => ctx.onRequestRemove({ product: row.original, mode })}
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 56,
            minSize: 56,
        },
    ];
}

interface ProductNameCellProps {
    product: AdminProduct;
    ctx: ColumnContext;
}

/**
 * The product entity (CELLS.md kind 3): a 32px thumbnail tile, the name at 500 as the row's anchor and
 * link, and the SKU as the muted LTR second line. The SKU column folds in here, so on row hover or
 * focus the second line swaps to the row's quick actions (edit · quick edit · view · copy SKU).
 */
function ProductNameCell({ product, ctx }: ProductNameCellProps) {
    const copy = useCopyToClipboard();
    const name = product.name[ctx.locale];
    const label = name || `#${product.id}`;
    const actionClass = "shrink-0 text-muted-foreground hover:text-foreground hover:underline";
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            <DataGridCellImage src={product.imageUrl} size={8} />
            <span className="flex min-w-0 flex-col">
                <Link
                    prefetch={false}
                    href={`/products/${product.id}` as never}
                    title={label}
                    className="truncate text-start font-medium text-foreground text-ui underline-offset-4 hover:underline"
                >
                    {/** `<bdi>` isolates a mixed-script name for shaping while the link keeps the page's alignment. */}
                    <bdi>{label}</bdi>
                </Link>
                <span className="grid min-w-0 [&>*]:col-start-1 [&>*]:row-start-1">
                    <span
                        className={cn(SECONDARY_LINE_CLASS, "group-focus-within/row:invisible group-hover/row:invisible")}
                        title={product.sku || undefined}
                    >
                        {product.sku ? <bdi dir="ltr">{product.sku}</bdi> : null}
                    </span>
                    <span className="invisible flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-meta opacity-0 transition-opacity group-focus-within/row:visible group-focus-within/row:opacity-100 group-hover/row:visible group-hover/row:opacity-100">
                        <button type="button" className={actionClass} onClick={() => ctx.onOpenDetail(product)}>
                            {ctx.t("actions.edit")}
                        </button>
                        <Separator />
                        <button type="button" className={actionClass} onClick={() => ctx.onToggleQuickEdit(String(product.id))}>
                            {ctx.t("actions.quickEdit")}
                        </button>
                        <Separator />
                        <Link
                            prefetch={false}
                            href={`/product/${product.slug[ctx.locale]}` as never}
                            target="_blank"
                            className={actionClass}
                        >
                            {ctx.t("actions.view")}
                        </Link>
                        {product.sku ? (
                            <>
                                <Separator />
                                <button
                                    type="button"
                                    className={actionClass}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        copy(product.sku);
                                    }}
                                >
                                    {ctx.t("copySku")}
                                </button>
                            </>
                        ) : null}
                    </span>
                </span>
            </span>
        </span>
    );
}

function Separator() {
    return <span className="size-1 shrink-0 rounded-full bg-border-strong" aria-hidden="true" />;
}

interface StockCellProps {
    quantity: number | null;
    stockStatus: StockStatus;
    lowStock: boolean;
    locale: Locale;
    stockT: TFunction;
    t: TFunction;
}

/**
 * The stock cell (CELLS.md kind 7 plus one attention pill). The state is the product's availability
 * exactly as the stock filter reads it (`stockStatus`, derived by the API from the inventory rows), so
 * the filter and the column can never disagree; "low" comes from the same rule as the low-stock filter
 * (`lowStock`).
 *
 * ۱۸۱ موجود        ← the count at 500 with a muted unit, nothing to act on
 * ۳ کم‌موجود        ← warning attention pill (no dot: the status column owns the dot pill)
 * ۰ ناموجود        ← danger attention pill
 *
 * For products without an inventory row (untracked) the quantity is omitted, since the number would
 * always be `0` and read as out of stock by mistake: the muted state label stands alone.
 */
export function StockCell({ quantity, stockStatus, lowStock, locale, stockT, t }: StockCellProps) {
    /** A zero next to "In stock" / "Backorder" (untracked or backorderable stock) would read as sold out. */
    const tracked = quantity !== null && (quantity > 0 || stockStatus === "outofstock");
    const isLow = stockStatus === "instock" && lowStock;
    const label = isLow ? t("lowStock") : stockT(stockStatus);
    const tone = STOCK_ATTENTION_TONE[stockStatus] ?? (isLow ? "warning" : undefined);
    const title = tracked ? `${formatNumber(quantity ?? 0, locale)} — ${label}` : label;

    if (tone === undefined) {
        if (!tracked) {
            return (
                <span className="truncate text-muted-foreground text-ui" title={title}>
                    {label}
                </span>
            );
        }
        return (
            <span className="inline-flex whitespace-nowrap" title={title}>
                <DataGridCellCount value={quantity} locale={locale} unit={label} />
            </span>
        );
    }
    return (
        <Badge tone={tone} title={title}>
            {tracked ? <span className="tabular-nums">{formatNumber(quantity ?? 0, locale)}</span> : null}
            <span>{label}</span>
        </Badge>
    );
}

interface VisibilityCellProps {
    productId: number;
    value: AdminProduct["catalogVisibility"];
    t: TFunction;
}

/**
 * Inline visibility toggle. Clicking flips between `hidden` and the previous shown state
 * (default `visible`); intermediate states `catalog` / `search` collapse to `hidden` on toggle.
 * Wire through `useBulkUpdateProducts({ ids: [id], catalogVisibility: … })` so the same
 * server-side audit + cache invalidation as the bulk action runs for free.
 */
function VisibilityCell({ productId, value, t }: VisibilityCellProps) {
    const mutation = useBulkUpdateProducts();
    const isHidden = value === "hidden";
    const Icon = isHidden ? EyeOff : Eye;
    const label = t(isHidden ? "columns.visibilityHidden" : "columns.visibilityShown");

    const onToggle = () => {
        if (mutation.isPending) return;
        mutation.mutate({
            ids: [productId],
            catalogVisibility: isHidden ? "visible" : "hidden",
        });
    };

    return (
        <button
            type="button"
            onClick={onToggle}
            disabled={mutation.isPending}
            aria-pressed={!isHidden}
            title={label}
            className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-foreground text-meta transition-colors hover:bg-accent hover:text-foreground",
                isHidden && "text-muted-foreground",
                mutation.isPending && "opacity-60",
            )}
        >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
        </button>
    );
}

interface SalePeriodCellProps {
    from: string | null;
    to: string | null;
    locale: Locale;
}

/** The sale window as muted dates; open ends read «…». */
function SalePeriodCell({ from, to, locale }: SalePeriodCellProps) {
    if (from === null && to === null) return <DataGridCellEmpty />;
    const display = [from, to].map((iso) => (iso === null ? "…" : formatDate(iso, locale))).join(" → ");
    return (
        <span className="block truncate text-muted-foreground text-ui tabular-nums" title={display}>
            {display}
        </span>
    );
}

interface TaxonomyChipsProps {
    terms: TaxonomyRef[];
    kind: TaxonomyKind;
    onOpen: (kind: TaxonomyKind, term: TaxonomyRef) => void;
    t: TFunction;
}

/** The §6.7 tag chip (CELLS.md kind 10): neutral fill, muted text, no outline, no colour. */
const TAG_CHIP_CLASS =
    "inline-flex h-5 max-w-28 items-center truncate rounded-md bg-muted px-2 text-meta text-muted-foreground transition-colors hover:bg-secondary-hover hover:text-foreground";

/**
 * Renders a product's taxonomy terms as clickable tag chips (CELLS.md kind 10): the first two inline,
 * the remainder collapsed into a `+N` count chip that pops the full set on hover. Each chip opens the
 * editable taxonomy detail sheet for that term. Falls back to `#<id>` when a term has no name in the
 * active locale (untranslated term). Empty is blank: a product without tags is the norm.
 */
function TaxonomyChips({ terms, kind, onOpen, t }: TaxonomyChipsProps) {
    if (terms.length === 0) return null;
    const head = terms.slice(0, 2);
    const tail = terms.slice(2);
    return (
        <div className="flex min-w-0 items-center gap-1 overflow-hidden">
            {head.map((term) => (
                <TaxonomyChip key={term.id} term={term} kind={kind} onOpen={onOpen} />
            ))}
            {tail.length > 0 && (
                <HoverCard>
                    <HoverCardTrigger
                        render={
                            <button
                                type="button"
                                className="inline-flex h-5 shrink-0 items-center rounded-md bg-muted px-1.5 text-micro text-muted-foreground tabular-nums"
                            >
                                +{tail.length}
                            </button>
                        }
                    />
                    <HoverCardContent>
                        <p className="mb-1 font-medium text-meta">{t(`taxonomyAll.${kind}` as never)}</p>
                        <div className="flex flex-wrap gap-1">
                            {terms.map((term) => (
                                <TaxonomyChip key={term.id} term={term} kind={kind} onOpen={onOpen} />
                            ))}
                        </div>
                    </HoverCardContent>
                </HoverCard>
            )}
        </div>
    );
}

interface TaxonomyChipProps {
    term: TaxonomyRef;
    kind: TaxonomyKind;
    onOpen: (kind: TaxonomyKind, term: TaxonomyRef) => void;
}

/** One clickable taxonomy chip. Stops row-open propagation so the click only opens the sheet. */
function TaxonomyChip({ term, kind, onOpen }: TaxonomyChipProps) {
    const label = term.name || `#${term.id}`;
    return (
        <button
            type="button"
            title={label}
            onClick={(event) => {
                event.stopPropagation();
                onOpen(kind, term);
            }}
            className={cn(TAG_CHIP_CLASS, "shrink-0")}
        >
            <span className="truncate">{label}</span>
        </button>
    );
}
