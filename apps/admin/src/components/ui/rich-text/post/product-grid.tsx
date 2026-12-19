"use client";

import {
    POST_DEFAULTS,
    POST_GRID_MAX,
    POST_GRID_MIN,
    POST_TEXT_CAPS,
    type ProductGridColumns,
    type ProductGridSource,
} from "@raayti/composer/post";
import { mergeAttributes, Node, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { ProductPicker } from "#/components/business/product-picker";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { AlertTriangle, Layers, ListOrdered } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useCollections } from "#/lib/queries/marketing";
import { type PickerRowState, useProductPickerRows } from "#/lib/queries/product-picker";
import { cn } from "#/lib/utils";

import { BlockPopoverButton, BlockShell, INLINE_FIELD, RemoveBlockButton, ToolbarDivider } from "./block-shell";
import { productWarning } from "./product-card";
import {
    gridHasRoom,
    parseProductIdsData,
    productGridProblem,
    readGridColumns,
    readGridLimit,
    readGridSource,
    readId,
    readProductIds,
} from "./product-grid-model";
import { ProductTile, ProductTileSlot } from "./product-preview";

/** The limits a collection grid offers (2–8). */
const LIMITS = Array.from({ length: POST_GRID_MAX - POST_GRID_MIN + 1 }, (_, index) => String(POST_GRID_MIN + index));

/**
 * A row of products («شبکهٔ محصولات»): 2–8 hand-picked products in drag-and-drop order, or the
 * first products of a collection (2–8), in 2–4 columns with an optional title. An atom; the
 * attributes of the source not in use are kept while editing (switching back restores them) but
 * never stored. A grid that is not complete yet (too few products, no collection) stays in the
 * editor with a notice and is left out of the saved post (`stripEditorOnly`). A top-level block.
 */
export const ProductGrid = Node.create({
    name: "productGrid",
    group: "topBlock",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            source: {
                default: "manual",
                parseHTML: (element: HTMLElement) => readGridSource(element.getAttribute("data-source")),
            },
            product_ids: {
                default: [],
                parseHTML: (element: HTMLElement) => parseProductIdsData(element.getAttribute("data-product-ids")),
            },
            collection_id: {
                default: null,
                parseHTML: (element: HTMLElement) => readId(element.getAttribute("data-collection-id")),
            },
            limit: {
                default: POST_DEFAULTS.productGridLimit,
                parseHTML: (element: HTMLElement) => readGridLimit(element.getAttribute("data-limit")),
            },
            columns: {
                default: POST_DEFAULTS.productGridColumns,
                parseHTML: (element: HTMLElement) => readGridColumns(element.getAttribute("data-columns")),
            },
            title: { default: "", parseHTML: (element: HTMLElement) => element.getAttribute("data-title") ?? "" },
        };
    },

    parseHTML() {
        return [{ tag: "div[data-post-product-grid]" }];
    },

    renderHTML({ node, HTMLAttributes }) {
        const collection = readId(node.attrs.collection_id);
        return [
            "div",
            mergeAttributes(HTMLAttributes, {
                "data-post-product-grid": "",
                "data-source": readGridSource(node.attrs.source),
                "data-product-ids": JSON.stringify(readProductIds(node.attrs.product_ids)),
                "data-collection-id": collection === null ? null : String(collection),
                "data-limit": String(readGridLimit(node.attrs.limit)),
                "data-columns": String(readGridColumns(node.attrs.columns)),
                "data-title": (node.attrs.title as string) || null,
            }),
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(ProductGridView);
    },
});

/** Inserts an empty hand-picked product grid at the selection; its picker fills it. */
export function insertProductGrid(editor: Editor): boolean {
    return editor.chain().focus().insertContent({ type: "productGrid" }).run();
}

/**
 * The grid's columns on the canvas, as the storefront lays them out on a wide screen; on a phone
 * two, so the cards and their prices fit the column.
 */
const PREVIEW_COLUMNS: Record<ProductGridColumns, string> = {
    2: "grid-cols-2",
    3: "grid-cols-2 sm:grid-cols-3",
    4: "grid-cols-2 sm:grid-cols-4",
};

function ProductGridView({ node, updateAttributes, deleteNode, editor, selected }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.productGrid");
    const locale = useLocale() as "fa" | "en";
    const ids = { picker: useId(), collection: useId(), limit: useId() };
    const source = readGridSource(node.attrs.source);
    const productIds = useMemo(() => readProductIds(node.attrs.product_ids), [node.attrs.product_ids]);
    const collectionId = readId(node.attrs.collection_id);
    const limit = readGridLimit(node.attrs.limit);
    const columns = readGridColumns(node.attrs.columns);
    const title = (node.attrs.title as string) ?? "";
    const editable = editor.isEditable;
    const problem = productGridProblem({ source, productIds, collectionId });
    const rows = useProductPickerRows(source === "manual" ? productIds : []);
    const unpublished = rows.filter((row) => productWarning(row) !== null);
    const number = (value: number) => formatNumber(value, locale);
    const empty = source === "manual" ? productIds.length === 0 : collectionId === null;
    const [managing, setManaging] = useState(false);

    /**
     * Where the grid's products come from: hand-picked (the sortable list with its search) or a
     * collection and how many of its products. In a popover from the toolbar once the grid has
     * products, in place under an empty one (picking is then its only job).
     */
    const sourceForm = (
        <>
            <SegmentedControl
                aria-label={t("source")}
                value={source}
                onValueChange={(next: ProductGridSource) => updateAttributes({ source: next })}
                className="w-full"
            >
                <SegmentedControlItem value="manual" className="flex-1">
                    {t("manual")}
                </SegmentedControlItem>
                <SegmentedControlItem value="collection" className="flex-1">
                    {t("collection")}
                </SegmentedControlItem>
            </SegmentedControl>
            {source === "manual" ? (
                <ProductPicker
                    id={ids.picker}
                    value={productIds}
                    display="sortable"
                    aria-label={t("products")}
                    placeholder={t("addProducts", { max: number(POST_GRID_MAX) })}
                    unavailable={(product) =>
                        productIds.includes(product.id) || gridHasRoom(productIds)
                            ? null
                            : t("full", { max: number(POST_GRID_MAX) })
                    }
                    onChange={(next) => updateAttributes({ product_ids: readProductIds(next) })}
                />
            ) : (
                <CollectionSource
                    ids={ids}
                    collectionId={collectionId}
                    limit={limit}
                    editable={editable}
                    onCollection={(id) => updateAttributes({ collection_id: id })}
                    onLimit={(next) => updateAttributes({ limit: next })}
                />
            )}
        </>
    );

    return (
        <BlockShell
            as="section"
            selected={selected}
            editable={editable}
            label={t("label")}
            toolbar={
                <>
                    <SegmentedControl
                        aria-label={t("columns")}
                        value={String(columns)}
                        onValueChange={(next: string) => updateAttributes({ columns: Number(next) as ProductGridColumns })}
                    >
                        {(["2", "3", "4"] as const).map((value) => (
                            <SegmentedControlItem
                                key={value}
                                value={value}
                                aria-label={t("columnsCount", { count: number(Number(value)) })}
                                title={t("columnsCount", { count: number(Number(value)) })}
                            >
                                {number(Number(value))}
                            </SegmentedControlItem>
                        ))}
                    </SegmentedControl>
                    {!empty && (
                        <>
                            <ToolbarDivider />
                            <BlockPopoverButton
                                label={t("manage")}
                                icon={source === "manual" ? <ListOrdered aria-hidden="true" /> : <Layers aria-hidden="true" />}
                                open={managing}
                                onOpenChange={setManaging}
                            >
                                {sourceForm}
                            </BlockPopoverButton>
                        </>
                    )}
                    <RemoveBlockButton onRemove={deleteNode} />
                </>
            }
            trayAlways
            tray={empty ? sourceForm : undefined}
        >
            <div contentEditable={false} data-drag-handle="" className="flex flex-col gap-2">
                {(title !== "" || editable) && (
                    <input
                        type="text"
                        dir="auto"
                        value={title}
                        readOnly={!editable}
                        maxLength={POST_TEXT_CAPS.gridTitle}
                        placeholder={t("titlePlaceholder")}
                        aria-label={t("title")}
                        onChange={(event) => updateAttributes({ title: event.target.value })}
                        className={cn(
                            INLINE_FIELD,
                            "h-8 font-semibold text-foreground-heading text-heading placeholder:font-normal",
                            title === "" && "hidden group-data-[active]/block:block",
                        )}
                    />
                )}
                <GridPreview source={source} rows={rows} limit={limit} columns={columns} collectionId={collectionId} />
            </div>
            {(problem !== null || unpublished.length > 0) && (
                <div contentEditable={false} className="mt-2 flex flex-col gap-1 text-meta">
                    {problem !== null && (
                        <p className="flex items-center gap-1.5 text-warning">
                            <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                            {problem === "tooFew" ? t("tooFew", { min: number(POST_GRID_MIN) }) : t("noCollection")}
                        </p>
                    )}
                    {unpublished.length > 0 && (
                        <p className="flex items-center gap-1.5 text-muted-foreground">
                            <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0 text-warning" />
                            {t("hidden", { count: unpublished.length, formatted: number(unpublished.length) })}
                        </p>
                    )}
                </div>
            )}
        </BlockShell>
    );
}

/**
 * The grid as the shopper sees it: the picked products' tiles, or (a collection's grid, filled on
 * the storefront) as many empty tiles as it will show under the collection's name. Nothing picked
 * yet: two empty tiles hold the shape.
 */
function GridPreview({
    source,
    rows,
    limit,
    columns,
    collectionId,
}: {
    source: ProductGridSource;
    rows: PickerRowState[];
    limit: number;
    columns: ProductGridColumns;
    collectionId: number | null;
}) {
    const t = useTranslations("RichTextEditor.blocks.productGrid");
    const slots = source === "manual" ? Math.max(0, POST_GRID_MIN - rows.length) : limit;
    return (
        <div className="flex flex-col gap-2">
            {source === "collection" && collectionId !== null && <CollectionLine id={collectionId} limit={limit} />}
            <ul aria-label={t("label")} className={cn("grid gap-2", PREVIEW_COLUMNS[columns])}>
                {source === "manual" && rows.map((row, index) => <ProductTile key={`${row.id}-${index}`} row={row} />)}
                {Array.from({ length: slots }, (_, index) => (
                    <ProductTileSlot key={`slot-${index}`} />
                ))}
            </ul>
        </div>
    );
}

/** «۴ محصول از مجموعهٔ «…»» over a collection grid's empty tiles. */
function CollectionLine({ id, limit }: { id: number; limit: number }) {
    const t = useTranslations("RichTextEditor.blocks.productGrid");
    const locale = useLocale() as "fa" | "en";
    const name = useCollections().data?.find((row) => row.id === id)?.title;
    if (name === undefined) return null;
    return (
        <p className="text-meta text-muted-foreground">{t("collectionPreview", { count: formatNumber(limit, locale), name })}</p>
    );
}

interface CollectionSourceProps {
    ids: { collection: string; limit: string };
    collectionId: number | null;
    limit: number;
    editable: boolean;
    onCollection: (id: number) => void;
    onLimit: (limit: number) => void;
}

/** The collection a grid shows and how many of its products (2–8). */
function CollectionSource({ ids, collectionId, limit, editable, onCollection, onLimit }: CollectionSourceProps) {
    const t = useTranslations("RichTextEditor.blocks.productGrid");
    const locale = useLocale() as "fa" | "en";
    const collections = useCollections();
    const list = collections.data ?? [];
    const titleOf = (id: number) => list.find((row) => row.id === id)?.title ?? t("collectionMissing", { id: String(id) });
    return (
        <div className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-48 flex-1 flex-col gap-1">
                <label htmlFor={ids.collection} className="font-medium text-meta">
                    {t("collectionLabel")}
                </label>
                <Select
                    value={collectionId === null ? null : String(collectionId)}
                    disabled={!editable || collections.isPending}
                    onValueChange={(value) => {
                        const id = readId(value);
                        if (id !== null) onCollection(id);
                    }}
                >
                    <SelectTrigger id={ids.collection}>
                        <SelectValue placeholder={collections.isPending ? t("collectionsLoading") : t("collectionPick")}>
                            {(value: string | null) => (value === null ? null : titleOf(Number(value)))}
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {list.map((row) => (
                            <SelectItem key={row.id} value={String(row.id)}>
                                {row.title}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {!collections.isPending && list.length === 0 && (
                    <p className="text-meta text-muted-foreground">{t("noCollections")}</p>
                )}
            </div>
            <div className="flex w-32 flex-col gap-1">
                <label htmlFor={ids.limit} className="font-medium text-meta">
                    {t("limit")}
                </label>
                <Select
                    value={String(limit)}
                    disabled={!editable}
                    onValueChange={(value) => {
                        if (value !== null) onLimit(readGridLimit(Number(value)));
                    }}
                >
                    <SelectTrigger id={ids.limit}>
                        <SelectValue>{(value: string) => formatNumber(Number(value), locale)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {LIMITS.map((value) => (
                            <SelectItem key={value} value={value}>
                                {formatNumber(Number(value), locale)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
        </div>
    );
}
