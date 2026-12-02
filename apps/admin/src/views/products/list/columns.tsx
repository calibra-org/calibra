"use client";

import type { Locale } from "@raayti/shared/i18n";
import { Eye, EyeOff, ImageOff, Tag as TagIcon } from "lucide-react";
import type { useTranslations } from "next-intl";

type TFunction = ReturnType<typeof useTranslations>;

import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Badge } from "#/components/ui/badge";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef, DataTableColumnHeader, type SortState } from "#/components/ui/data-grid";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "#/components/ui/hover-card";
import { formatDate, formatMoney, formatNumber, formatRelativeTime } from "#/lib/format";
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
            id: "image",
            meta: { headerClassName: "!px-2", cellClassName: "!px-2" },
            header: () => (
                <span className="sr-only" aria-hidden="true">
                    {ctx.t("columns.image")}
                </span>
            ),
            cell: ({ row }) => {
                if (row.original.imageUrl === null) {
                    return (
                        <div className="grid size-7 place-items-center rounded-md bg-muted text-faint">
                            <ImageOff className="size-3.5" aria-hidden="true" />
                        </div>
                    );
                }
                return (
                    // oxlint-disable-next-line nextjs/no-img-element -- mock CDN avoids next/image remote-patterns config
                    <img
                        src={row.original.imageUrl}
                        alt={row.original.name[ctx.locale]}
                        className="size-7 rounded-md object-cover"
                        loading="lazy"
                    />
                );
            },
            enableSorting: false,
            size: 56,
            minSize: 56,
        },
        {
            id: "name",
            header: sortableHeader("name", ctx.t("columns.name")),
            /** The name over its hover actions (edit · quick edit · view). */
            meta: { lines: 2 },
            size: 280,
            cell: ({ row }) => {
                const product = row.original;
                return (
                    <div className="flex min-w-0 flex-col overflow-hidden">
                        <Link
                            prefetch={false}
                            href={`/products/${product.id}` as never}
                            title={product.name[ctx.locale] || undefined}
                            className="truncate text-start font-medium text-foreground underline-offset-4 hover:underline"
                        >
                            {/** `<bdi>` isolates a mixed-script name for shaping while the link keeps the page's alignment. */}
                            <bdi>{product.name[ctx.locale] || `#${product.id}`}</bdi>
                        </Link>
                        <div className="invisible flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-meta opacity-0 transition-opacity group-focus-within/row:visible group-focus-within/row:opacity-100 group-hover/row:visible group-hover/row:opacity-100">
                            <button
                                type="button"
                                className="shrink-0 text-muted-foreground hover:text-foreground hover:underline"
                                onClick={() => ctx.onOpenDetail(product)}
                            >
                                {ctx.t("actions.edit")}
                            </button>
                            <Separator />
                            <button
                                type="button"
                                className="shrink-0 text-muted-foreground hover:text-foreground hover:underline"
                                onClick={() => ctx.onToggleQuickEdit(String(product.id))}
                            >
                                {ctx.t("actions.quickEdit")}
                            </button>
                            <Separator />
                            <Link
                                prefetch={false}
                                href={`/product/${product.slug[ctx.locale]}` as never}
                                target="_blank"
                                className="shrink-0 text-muted-foreground hover:text-foreground hover:underline"
                            >
                                {ctx.t("actions.view")}
                            </Link>
                        </div>
                    </div>
                );
            },
            enableSorting: true,
        },
        {
            id: "price",
            header: sortableHeader("price", ctx.t("columns.price")),
            meta: { cellClassName: "text-start", lines: 2 },
            cell: ({ row }) => {
                const product = row.original;
                return (
                    <div className="flex flex-col items-start whitespace-nowrap text-start tabular-nums">
                        <span className="font-medium">{formatMoney(product.salePrice ?? product.regularPrice, ctx.locale)}</span>
                        {product.salePrice !== null && (
                            <span className="text-muted-foreground text-meta line-through">
                                {formatMoney(product.regularPrice, ctx.locale)}
                            </span>
                        )}
                    </div>
                );
            },
            /** Fits an 8-digit toman amount ("10,933,730 Toman") with the cell padding on both sides. */
            size: 170,
            minSize: 160,
        },
        {
            id: "sku",
            header: sortableHeader("sku", ctx.t("columns.sku")),
            size: 140,
            cell: ({ row }) => (
                <button
                    type="button"
                    dir="ltr"
                    onClick={(event) => {
                        event.stopPropagation();
                        void navigator.clipboard?.writeText(row.original.sku);
                    }}
                    className="block w-fit max-w-full truncate text-start font-mono text-muted-foreground text-meta hover:text-foreground"
                    title={row.original.sku || ctx.t("copySku")}
                >
                    {row.original.sku || "—"}
                </button>
            ),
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
            cell: ({ row }) =>
                row.original.stockQuantity === null ? (
                    <span className="text-muted-foreground">—</span>
                ) : (
                    <span className="tabular-nums">{formatNumber(row.original.stockQuantity, ctx.locale)}</span>
                ),
            enableSorting: false,
            size: 100,
        },
        {
            id: "createdAt",
            header: sortableHeader("created_at", ctx.t("columns.createdAt")),
            cell: ({ row }) => (
                <time
                    dateTime={row.original.createdAt}
                    title={formatDate(row.original.createdAt, ctx.locale)}
                    className="text-muted-foreground text-meta"
                >
                    {formatDate(row.original.createdAt, ctx.locale)}
                </time>
            ),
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
            cell: ({ row }) => {
                const product = row.original;
                return (
                    /** The status alone (spec §8.A): the relative "updated" stamp moved into the hover title. */
                    <span
                        className="inline-flex"
                        title={`${formatDate(product.updatedAt, ctx.locale)} · ${formatRelativeTime(product.updatedAt, ctx.locale)}`}
                    >
                        <StatusBadge tone={productStatusTone[product.status]}>{ctx.statusT(product.status)}</StatusBadge>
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

function Separator() {
    return <span className="size-1 rounded-full bg-border-strong" aria-hidden="true" />;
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
 * Compact stock cell (spec §8.A: one attention pill, only when it needs attention). The state is the
 * product's availability exactly as the stock filter reads it (`stockStatus`, derived by the API from
 * the inventory rows), so the filter and the column can never disagree; "low" comes from the same rule
 * as the low-stock filter (`lowStock`).
 *
 * ۱۸۱ موجود        ← plain text, nothing to act on
 * ۳ کم‌موجود        ← warning attention pill
 * ۰ ناموجود        ← danger attention pill
 *
 * For products without an inventory row (untracked) the quantity is omitted, since the number would
 * always be `0` and read as out of stock by mistake.
 */
export function StockCell({ quantity, stockStatus, lowStock, locale, stockT, t }: StockCellProps) {
    /** A zero next to "In stock" / "Backorder" (untracked or backorderable stock) would read as sold out. */
    const tracked = quantity !== null && (quantity > 0 || stockStatus === "outofstock");
    const isLow = stockStatus === "instock" && lowStock;
    const label = isLow ? t("lowStock") : stockT(stockStatus);
    const tone = STOCK_ATTENTION_TONE[stockStatus] ?? (isLow ? "warning" : undefined);
    const qty = tracked ? <span className="tabular-nums">{formatNumber(quantity ?? 0, locale)}</span> : null;
    const title = tracked ? `${formatNumber(quantity ?? 0, locale)} — ${label}` : label;

    if (tone === undefined) {
        return (
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-ui" title={title}>
                {qty !== null && <span className="text-foreground">{qty}</span>}
                <span className="text-muted-foreground">{label}</span>
            </span>
        );
    }
    return (
        <Badge tone={tone} title={title}>
            {qty}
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

function SalePeriodCell({ from, to, locale }: SalePeriodCellProps) {
    if (from === null && to === null) return <span className="text-muted-foreground">—</span>;
    const display = [from, to].map((iso) => (iso === null ? "…" : formatDate(iso, locale))).join("→");
    return (
        <span className="flex min-w-0 items-center gap-1 text-meta text-muted-foreground" title={display}>
            <TagIcon className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{display}</span>
        </span>
    );
}

interface TaxonomyChipsProps {
    terms: TaxonomyRef[];
    kind: TaxonomyKind;
    onOpen: (kind: TaxonomyKind, term: TaxonomyRef) => void;
    t: TFunction;
}

/**
 * Renders a product's taxonomy terms as clickable chips: the first two inline, the remainder
 * collapsed into a `+N` chip that pops the full set on hover. Each chip opens the editable
 * taxonomy detail sheet for that term. Falls back to `#<id>` when a term has no name in the
 * active locale (untranslated term).
 */
function TaxonomyChips({ terms, kind, onOpen, t }: TaxonomyChipsProps) {
    if (terms.length === 0) return <span className="text-muted-foreground">—</span>;
    const head = terms.slice(0, 2);
    const tail = terms.slice(2);
    return (
        <div className="flex items-center gap-1">
            {head.map((term) => (
                <TaxonomyChip key={term.id} term={term} kind={kind} onOpen={onOpen} />
            ))}
            {tail.length > 0 && (
                <HoverCard>
                    <HoverCardTrigger
                        render={
                            <button type="button" className={cn("rounded")}>
                                <Badge variant="secondary" className="text-micro tabular-nums">
                                    +{tail.length}
                                </Badge>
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
    return (
        <button
            type="button"
            onClick={(event) => {
                event.stopPropagation();
                onOpen(kind, term);
            }}
            className="max-w-[12rem] rounded-full"
        >
            <Badge variant="outline" className="max-w-full cursor-pointer truncate font-normal transition-colors hover:bg-accent">
                {term.name || `#${term.id}`}
            </Badge>
        </button>
    );
}
