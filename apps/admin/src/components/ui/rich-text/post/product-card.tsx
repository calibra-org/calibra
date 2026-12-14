"use client";

import { POST_DEFAULTS, POST_TEXT_CAPS, type ProductCardLayout } from "@raayti/composer/post";
import { mergeAttributes, Node, type ReactNodeViewProps, ReactNodeViewRenderer } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { ProductPicker } from "#/components/business/product-picker";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { AlertTriangle, RefreshCw, ShoppingBag } from "#/icons";
import { type PickerRowState, useProductPickerRows } from "#/lib/queries/product-picker";
import { cn } from "#/lib/utils";

import { BlockPopoverButton, BlockShell, INLINE_FIELD, RemoveBlockButton, ToolbarDivider } from "./block-shell";
import { readCardLayout, readId } from "./product-grid-model";
import { ProductCardPreview } from "./product-preview";

/**
 * One product, shown with its live price and stock on the storefront («کارت محصول»): an atom that
 * stores the product id, a layout (wide or compact) and an optional note under the card. The
 * product is picked with the admin's `ProductPicker` in the node view (an empty card shows it in
 * place; a filled one swaps through «تعویض» in its toolbar); a card without one stays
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

function ProductCardView({ node, updateAttributes, deleteNode, editor, selected }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.productCard");
    const ids = { picker: useId() };
    const productId = readId(node.attrs.product_id);
    const layout = readCardLayout(node.attrs.layout);
    const note = (node.attrs.note as string) ?? "";
    const editable = editor.isEditable;
    const value = useMemo(() => (productId === null ? [] : [productId]), [productId]);
    const rows = useProductPickerRows(value);
    const row = rows[0];
    const warning = productWarning(row);
    const [replacing, setReplacing] = useState(false);

    const picker = (
        <ProductPicker
            id={ids.picker}
            value={value}
            multiple={false}
            display="none"
            placeholder={productId === null ? t("pick") : t("change")}
            onChange={(next) => {
                if (next[0] === undefined) return;
                updateAttributes({ product_id: next[0] });
                setReplacing(false);
            }}
        />
    );

    return (
        <BlockShell
            selected={selected}
            editable={editable}
            label={t("label")}
            toolbar={
                <>
                    <SegmentedControl
                        aria-label={t("layout")}
                        value={layout}
                        onValueChange={(next: ProductCardLayout) => updateAttributes({ layout: next })}
                    >
                        <SegmentedControlItem value="horizontal">{t("horizontal")}</SegmentedControlItem>
                        <SegmentedControlItem value="compact">{t("compact")}</SegmentedControlItem>
                    </SegmentedControl>
                    <ToolbarDivider />
                    {productId !== null && (
                        <BlockPopoverButton
                            label={t("replace")}
                            icon={<RefreshCw aria-hidden="true" />}
                            open={replacing}
                            onOpenChange={setReplacing}
                        >
                            {picker}
                        </BlockPopoverButton>
                    )}
                    <RemoveBlockButton onRemove={deleteNode} />
                </>
            }
        >
            {row === undefined ? (
                <div
                    contentEditable={false}
                    data-drag-handle=""
                    className="flex flex-col gap-3 rounded-lg border border-border border-dashed p-4"
                >
                    <p className="flex items-center gap-2 text-muted-foreground text-ui">
                        <ShoppingBag aria-hidden="true" className="size-4 shrink-0" />
                        {t("empty")}
                    </p>
                    {editable && picker}
                </div>
            ) : (
                <ProductCardPreview row={row} layout={layout}>
                    {(note !== "" || editable) && (
                        <input
                            type="text"
                            dir="auto"
                            value={note}
                            readOnly={!editable}
                            maxLength={POST_TEXT_CAPS.productNote}
                            placeholder={t("notePlaceholder")}
                            aria-label={t("note")}
                            onChange={(event) => updateAttributes({ note: event.target.value })}
                            className={cn(
                                INLINE_FIELD,
                                "mt-3 h-8 border-border-subtle border-t pt-2 text-muted-foreground text-ui",
                                note === "" && "hidden group-data-[active]/block:block",
                            )}
                        />
                    )}
                </ProductCardPreview>
            )}
            {warning !== null && (
                <p contentEditable={false} className="mt-2 flex items-center gap-1.5 text-meta text-warning">
                    <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                    {t(warning)}
                </p>
            )}
        </BlockShell>
    );
}
