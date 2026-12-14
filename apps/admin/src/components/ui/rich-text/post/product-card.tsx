"use client";

import { POST_DEFAULTS, POST_TEXT_CAPS, type ProductCardLayout } from "@raayti/composer/post";
import { mergeAttributes, Node, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { useId, useMemo } from "react";

import { ProductPicker } from "#/components/business/product-picker";
import { ProductRowBody, ProductThumb, SkeletonRowBody } from "#/components/business/product-picker/product-row";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { AlertTriangle, ShoppingBag } from "#/icons";
import type { PickerProduct } from "#/lib/products/product-picker";
import { type PickerRowState, useProductPickerRows } from "#/lib/queries/product-picker";
import { cn } from "#/lib/utils";

import { readCardLayout, readId } from "./product-grid-model";

/**
 * One product, shown with its live price and stock on the storefront («کارت محصول»): an atom that
 * stores the product id, a layout (wide or compact) and an optional note under the card. The
 * product is picked with the admin's `ProductPicker` in the node view; a card without one stays
 * in the editor but is left out of the saved post (`stripEditorOnly`). A top-level block.
 */
export const ProductCard = Node.create({
    name: "productCard",
    group: "topBlock",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            product_id: { default: null, parseHTML: (element: HTMLElement) => readId(element.getAttribute("data-product-id")) },
            layout: {
                default: POST_DEFAULTS.productCardLayout,
                parseHTML: (element: HTMLElement) => readCardLayout(element.getAttribute("data-layout")),
            },
            note: { default: "", parseHTML: (element: HTMLElement) => element.getAttribute("data-note") ?? "" },
        };
    },

    parseHTML() {
        return [{ tag: "div[data-post-product-card]" }];
    },

    renderHTML({ node, HTMLAttributes }) {
        const id = readId(node.attrs.product_id);
        return [
            "div",
            mergeAttributes(HTMLAttributes, {
                "data-post-product-card": "",
                "data-product-id": id === null ? null : String(id),
                "data-layout": readCardLayout(node.attrs.layout),
                "data-note": (node.attrs.note as string) || null,
            }),
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(ProductCardView);
    },
});

/** Inserts an empty product card at the selection; its picker chooses the product. */
export function insertProductCard(editor: Editor): boolean {
    return editor.chain().focus().insertContent({ type: "productCard" }).run();
}

/** Why a picked product would not show on the storefront: missing (deleted) or not published. */
export function productWarning(row: PickerRowState | undefined): "missing" | "unpublished" | null {
    if (row === undefined || row.status === "loading") return null;
    if (row.status === "missing" || row.row.deleted) return "missing";
    return row.row.status === "publish" ? null : "unpublished";
}

/** The product's row in the card view (the picker's row: thumbnail, name, facts, price, stock). */
export function ProductPreviewRow({ row, compact = false }: { row: PickerRowState; compact?: boolean }) {
    const t = useTranslations("ProductPicker");
    let body;
    if (row.status === "loading") body = <SkeletonRowBody />;
    else if (row.status === "missing") {
        body = (
            <>
                <ProductThumb src={null} />
                <span className="min-w-0 flex-1 text-muted-foreground text-ui">{t("missing", { id: String(row.id) })}</span>
            </>
        );
    } else body = <ProductRowBody product={row.row as PickerProduct} />;
    return (
        <div className={cn("flex items-center gap-3 rounded-md border border-border bg-card px-2", compact ? "h-14" : "h-16")}>
            {body}
        </div>
    );
}

function ProductCardView({ node, updateAttributes, editor, selected }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.productCard");
    const ids = { picker: useId(), note: useId() };
    const productId = readId(node.attrs.product_id);
    const layout = readCardLayout(node.attrs.layout);
    const note = (node.attrs.note as string) ?? "";
    const editable = editor.isEditable;
    const value = useMemo(() => (productId === null ? [] : [productId]), [productId]);
    const rows = useProductPickerRows(value);
    const row = rows[0];
    const warning = productWarning(row);

    return (
        <NodeViewWrapper
            className={cn(
                "my-3 flex flex-col gap-2 rounded-md border border-border bg-inset p-3",
                selected && "outline-2 outline-selected-edge outline-offset-2",
            )}
        >
            <div contentEditable={false} data-drag-handle="" className="flex items-center gap-2 font-medium text-ui">
                <ShoppingBag aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                {t("label")}
            </div>
            <div contentEditable={false} className="flex flex-col gap-2">
                {row !== undefined && <ProductPreviewRow row={row} compact={layout === "compact"} />}
                {warning !== null && (
                    <p className="flex items-center gap-1.5 text-meta text-warning">
                        <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                        {t(warning)}
                    </p>
                )}
                {editable && (
                    <ProductPicker
                        id={ids.picker}
                        value={value}
                        multiple={false}
                        display="none"
                        placeholder={productId === null ? t("pick") : t("change")}
                        onChange={(next) => {
                            if (next[0] !== undefined) updateAttributes({ product_id: next[0] });
                        }}
                    />
                )}
                {productId === null && <p className="text-meta text-muted-foreground">{t("empty")}</p>}
            </div>
            <div contentEditable={false} className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-48 flex-1 flex-col gap-1">
                    <label htmlFor={ids.note} className="font-medium text-meta">
                        {t("note")}
                    </label>
                    <input
                        id={ids.note}
                        type="text"
                        dir="auto"
                        value={note}
                        readOnly={!editable}
                        maxLength={POST_TEXT_CAPS.productNote}
                        placeholder={t("notePlaceholder")}
                        onChange={(event) => updateAttributes({ note: event.target.value })}
                        className="h-9 rounded-md border border-input bg-field px-3 text-ui outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus-halo"
                    />
                </div>
                <SegmentedControl
                    aria-label={t("layout")}
                    value={layout}
                    disabled={!editable}
                    onValueChange={(next: ProductCardLayout) => updateAttributes({ layout: next })}
                >
                    <SegmentedControlItem value="horizontal">{t("horizontal")}</SegmentedControlItem>
                    <SegmentedControlItem value="compact">{t("compact")}</SegmentedControlItem>
                </SegmentedControl>
            </div>
        </NodeViewWrapper>
    );
}
