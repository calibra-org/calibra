"use client";

import { mergeAttributes, Node, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo } from "react";

import { ProductPicker } from "#/components/business/product-picker";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { AlertTriangle, LayoutGrid } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useCollections } from "#/lib/queries/marketing";
import { useProductPickerRows } from "#/lib/queries/product-picker";
import { cn } from "#/lib/utils";

import {
    POST_DEFAULTS,
    POST_GRID_MAX,
    POST_GRID_MIN,
    POST_TEXT_CAPS,
    type ProductGridColumns,
    type ProductGridSource,
} from "./post-model";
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

function ProductGridView({ node, updateAttributes, editor, selected }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.productGrid");
    const locale = useLocale() as "fa" | "en";
    const ids = { title: useId(), picker: useId(), collection: useId(), limit: useId() };
    const source = readGridSource(node.attrs.source);
    const productIds = useMemo(() => readProductIds(node.attrs.product_ids), [node.attrs.product_ids]);
    const collectionId = readId(node.attrs.collection_id);
    const limit = readGridLimit(node.attrs.limit);
    const columns = readGridColumns(node.attrs.columns);
    const title = (node.attrs.title as string) ?? "";
    const editable = editor.isEditable;
    const problem = productGridProblem({ source, productIds, collectionId });
    const rows = useProductPickerRows(source === "manual" ? productIds : []);
    const unpublished = rows.filter(
        (row) => row.status === "missing" || (row.status === "ready" && row.row.status !== "publish"),
    );
    const number = (value: number) => formatNumber(value, locale);

    return (
        <NodeViewWrapper
            className={cn(
                "my-3 flex flex-col gap-3 rounded-md border border-border bg-inset p-3",
                selected && "outline-2 outline-selected-edge outline-offset-2",
            )}
        >
            <div contentEditable={false} className="flex flex-wrap items-center gap-2">
                <span data-drag-handle="" className="flex min-w-0 flex-1 items-center gap-2 font-medium text-ui">
                    <LayoutGrid aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    {t("label")}
                </span>
                <SegmentedControl
                    aria-label={t("source")}
                    value={source}
                    disabled={!editable}
                    onValueChange={(next: ProductGridSource) => updateAttributes({ source: next })}
                >
                    <SegmentedControlItem value="manual">{t("manual")}</SegmentedControlItem>
                    <SegmentedControlItem value="collection">{t("collection")}</SegmentedControlItem>
                </SegmentedControl>
                <SegmentedControl
                    aria-label={t("columns")}
                    value={String(columns)}
                    disabled={!editable}
                    onValueChange={(next: string) => updateAttributes({ columns: Number(next) as ProductGridColumns })}
                >
                    {(["2", "3", "4"] as const).map((value) => (
                        <SegmentedControlItem key={value} value={value}>
                            {t("columnsCount", { count: number(Number(value)) })}
                        </SegmentedControlItem>
                    ))}
                </SegmentedControl>
            </div>
            <div contentEditable={false} className="flex flex-col gap-1">
                <label htmlFor={ids.title} className="font-medium text-meta">
                    {t("title")}
                </label>
                <input
                    id={ids.title}
                    type="text"
                    dir="auto"
                    value={title}
                    readOnly={!editable}
                    maxLength={POST_TEXT_CAPS.gridTitle}
                    placeholder={t("titlePlaceholder")}
                    onChange={(event) => updateAttributes({ title: event.target.value })}
                    className="h-9 rounded-md border border-input bg-field px-3 text-ui outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus-halo"
                />
            </div>
            <div contentEditable={false}>
                {source === "manual" ? (
                    <ProductPicker
                        id={ids.picker}
                        value={productIds}
                        display="sortable"
                        disabled={!editable}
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
            </div>
            {(problem !== null || unpublished.length > 0) && (
                <div contentEditable={false} className="flex flex-col gap-1 text-meta">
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
        </NodeViewWrapper>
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
