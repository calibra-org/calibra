"use client";

import type { ProductCardLayout } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { PriceText, StockText } from "#/components/business/product-picker/product-row";
import { Skeleton } from "#/components/ui/skeleton";
import { Package } from "#/icons";
import type { PickerProduct } from "#/lib/products/product-picker";
import type { PickerRowState } from "#/lib/queries/product-picker";
import { cn } from "#/lib/utils";

/** A product's picture, or a quiet package glyph while it has none. */
function Picture({ src, className }: { src: string | null; className?: string }) {
    return (
        <span
            className={cn("grid shrink-0 place-items-center overflow-hidden rounded-md bg-inset", className)}
            aria-hidden="true"
        >
            {src ? (
                // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail inside a ProseMirror node view; next/image cannot render here
                <img src={src} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-contain" />
            ) : (
                <Package className="size-5 text-faint" />
            )}
        </span>
    );
}

/**
 * The product card as the storefront draws it in a post («کارت محصول»): the picture, the name and
 * the live price and stock, `horizontal` across the column or `compact` as wide as it needs. A
 * product that is still loading shows its shape; one that is gone says so.
 */
export function ProductCardPreview({
    row,
    layout,
    children,
}: {
    row: PickerRowState;
    layout: ProductCardLayout;
    /** The card's note line, under a hairline. */
    children?: ReactNode;
}) {
    const t = useTranslations("ProductPicker");
    const compact = layout === "compact";
    let body;
    if (row.status === "loading") {
        body = (
            <>
                <Skeleton className={cn("rounded-md", compact ? "size-14" : "size-20")} />
                <span className="flex min-w-0 flex-1 flex-col gap-2">
                    <Skeleton className="h-3.5 w-3/5" />
                    <Skeleton className="h-3 w-1/4" />
                </span>
            </>
        );
    } else if (row.status === "missing") {
        body = (
            <>
                <Picture src={null} className={compact ? "size-14" : "size-20"} />
                <span className="min-w-0 flex-1 text-muted-foreground text-ui">{t("missing", { id: String(row.id) })}</span>
            </>
        );
    } else {
        const product = row.row as PickerProduct;
        body = (
            <>
                <Picture src={product.thumbnailUrl} className={compact ? "size-14" : "size-20"} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="line-clamp-2 font-medium text-body text-foreground leading-6" title={product.name}>
                        {product.name}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ui">
                        <PriceText price={product.price} priceMax={product.priceMax} strike={product.regularPrice} />
                        <span className="text-meta">
                            <StockText stock={product.stock} quantity={product.stockQuantity} />
                        </span>
                    </span>
                </span>
            </>
        );
    }
    return (
        <div
            contentEditable={false}
            data-drag-handle=""
            className={cn("rounded-lg border border-border bg-card p-3", compact && "w-fit min-w-72 max-w-full")}
        >
            <div className="flex items-center gap-3">{body}</div>
            {children}
        </div>
    );
}

/** One product in a grid preview: the picture over the name and the price, as the storefront's grid tile. */
export function ProductTile({ row }: { row: PickerRowState }) {
    const t = useTranslations("ProductPicker");
    if (row.status === "loading") {
        return (
            <li className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2">
                <Skeleton className="aspect-square w-full rounded-md" />
                <Skeleton className="h-3 w-4/5" />
                <Skeleton className="h-3 w-2/5" />
            </li>
        );
    }
    const product = row.status === "ready" ? (row.row as PickerProduct) : null;
    return (
        <li className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-card p-2">
            <Picture src={product?.thumbnailUrl ?? null} className="aspect-square w-full" />
            <span className="line-clamp-2 min-h-9 text-foreground text-ui leading-[1.125rem]" title={product?.name}>
                {product?.name ?? t("missing", { id: String(row.id) })}
            </span>
            {product !== null && (
                <span className="text-ui">
                    <PriceText price={product.price} priceMax={product.priceMax} strike={product.regularPrice} />
                </span>
            )}
        </li>
    );
}

/** A grid slot whose product the storefront fills (a collection's grid): the tile's shape, empty. */
export function ProductTileSlot() {
    return (
        <li aria-hidden="true" className="flex flex-col gap-1.5 rounded-lg border border-border border-dashed p-2">
            <Picture src={null} className="aspect-square w-full bg-transparent" />
            <span className="h-2.5 w-4/5 rounded-full bg-muted" />
            <span className="h-2.5 w-2/5 rounded-full bg-muted" />
        </li>
    );
}
