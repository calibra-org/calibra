"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useMemo } from "react";

import { Skeleton } from "#/components/ui/skeleton";
import { Package } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import {
    highlightParts,
    highlightRanges,
    type PickerProduct,
    type PickerStock,
    type PickerVariation,
} from "#/lib/products/product-picker";
import { cn } from "#/lib/utils";

/**
 * Row geometry shared by the panel, its lazy placeholder and the selected list: every row is the
 * same fixed height whatever it shows (a two-line name, one line, a skeleton), so nothing below a
 * row moves when its data lands.
 */
export const ROW_HEIGHT_CLASS = "h-16";
export const THUMB_CLASS = "size-10 shrink-0 overflow-hidden rounded-md bg-inset";

/** A product or version thumbnail; a quiet glyph when there is no image. */
export function ProductThumb({ src, className }: { src: string | null; className?: string }) {
    return (
        <span className={cn("grid place-items-center", THUMB_CLASS, className)} aria-hidden="true">
            {src ? (
                // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns differ per tenant bucket
                <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-contain" />
            ) : (
                <Package className="size-4 text-faint" />
            )}
        </span>
    );
}

/** `text` with the query's words in bold (Persian-aware: «پلي» marks «پلی»). */
export function Highlight({ text, query }: { text: string; query: string }) {
    const parts = useMemo(() => highlightParts(text, highlightRanges(text, query)), [text, query]);
    return (
        <>
            {parts.map((part, index) =>
                part.hit ? (
                    <mark key={index} className="bg-transparent font-semibold text-foreground">
                        {part.text}
                    </mark>
                ) : (
                    <span key={index}>{part.text}</span>
                ),
            )}
        </>
    );
}

const STOCK_CLASS: Record<PickerStock, string> = {
    in_stock: "text-muted-foreground",
    on_backorder: "text-warning",
    out_of_stock: "text-danger",
};

/** «موجود: ۱۲» / «پیش‌سفارش» / «ناموجود» as quiet text; colour only for the two states that need a look. */
export function StockText({ stock, quantity }: { stock: PickerStock; quantity: number | null }) {
    const t = useTranslations("ProductPicker.stock");
    const locale = useLocale() as Locale;
    let label: string;
    if (stock === "in_stock") label = quantity === null ? t("in_stock") : t("count", { count: formatNumber(quantity, locale) });
    else label = t(stock);
    return <span className={cn("whitespace-nowrap", STOCK_CLASS[stock])}>{label}</span>;
}

/** The live price, a range for versions that differ («از …» on one line). */
export function PriceText({
    price,
    priceMax,
    strike,
}: {
    price: number | null;
    priceMax?: number | null;
    strike?: number | null;
}) {
    const t = useTranslations("ProductPicker");
    const locale = useLocale() as Locale;
    if (price === null) return <span className="text-faint">—</span>;
    const main = formatMoney(price, locale);
    return (
        <span className="whitespace-nowrap font-medium text-foreground tabular-nums">
            {priceMax !== null && priceMax !== undefined ? t("priceFrom", { price: main }) : main}
            {strike !== null && strike !== undefined && strike > price ? (
                <span className="sr-only">{t("wasPrice", { price: formatMoney(strike, locale) })}</span>
            ) : null}
        </span>
    );
}

/** A code (SKU / GTIN) in Latin order inside Persian text, with the query highlighted. */
function Code({ value, query }: { value: string; query: string }) {
    return (
        <bdi dir="ltr" className="tabular-nums">
            <Highlight text={value} query={query} />
        </bdi>
    );
}

/** The muted line under a product's name: SKU (or the version a code matched), versions, brand, status. */
function ProductFacts({ product, query, note }: { product: PickerProduct; query: string; note?: ReactNode }) {
    const t = useTranslations("ProductPicker");
    const locale = useLocale() as Locale;
    const facts: ReactNode[] = [];
    if (product.matchedVariation?.sku) {
        facts.push(
            <span key="version" className="whitespace-nowrap">
                {t("matchedVersion")} <Code value={product.matchedVariation.sku} query={query} />
            </span>,
        );
    } else if (product.sku) {
        facts.push(<Code key="sku" value={product.sku} query={query} />);
    }
    if (product.variationCount > 0) {
        facts.push(
            <span key="versions" className="whitespace-nowrap">
                {t("versions", { count: product.variationCount, formatted: formatNumber(product.variationCount, locale) })}
            </span>,
        );
    }
    if (product.brand) facts.push(<span key="brand">{product.brand}</span>);
    if (product.deleted) facts.push(<span key="status">{t("status.trash")}</span>);
    else if (product.status !== "publish") facts.push(<span key="status">{t(`status.${statusKey(product.status)}`)}</span>);
    if (note) facts.push(<span key="note">{note}</span>);
    return (
        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-meta text-muted-foreground">
            {facts.map((fact, index) => (
                <span
                    key={index}
                    className={cn("flex items-center gap-1.5", index === 0 ? "min-w-0 overflow-hidden" : "shrink-0")}
                >
                    {index > 0 ? <span aria-hidden="true">·</span> : null}
                    {fact}
                </span>
            ))}
        </span>
    );
}

function statusKey(status: string): "draft" | "pending" | "private" | "other" {
    return status === "draft" || status === "pending" || status === "private" ? status : "other";
}

interface ProductRowBodyProps {
    product: PickerProduct;
    query?: string;
    /** Shown in place of price + stock (why the row cannot be picked, or «افزوده شد ×۲»). */
    aside?: ReactNode;
    /** Extra muted fact after the others. */
    note?: ReactNode;
}

/**
 * The inside of a product row: thumbnail, the full name on up to two lines (never cut mid-word on
 * the first), its facts, and the price + stock column. Fills a {@link ROW_HEIGHT_CLASS} row.
 */
export function ProductRowBody({ product, query = "", aside, note }: ProductRowBodyProps) {
    return (
        <>
            <ProductThumb src={product.thumbnailUrl} />
            <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
                <span className="line-clamp-2 break-words text-foreground text-ui leading-[1.125rem]" title={product.name}>
                    <Highlight text={product.name} query={query} />
                </span>
                <ProductFacts product={product} query={query} note={note} />
            </span>
            <span className="flex w-24 shrink-0 flex-col items-end justify-center gap-0.5 text-end text-meta sm:w-28">
                {aside ?? (
                    <>
                        <PriceText price={product.price} priceMax={product.priceMax} strike={product.regularPrice} />
                        <StockText stock={product.stock} quantity={product.stockQuantity} />
                    </>
                )}
            </span>
        </>
    );
}

/** The inside of a version row (second step of an order line pick). */
export function VariationRowBody({
    variation,
    fallback,
    aside,
}: {
    variation: PickerVariation;
    fallback: string;
    aside?: ReactNode;
}) {
    return (
        <>
            <ProductThumb src={variation.thumbnailUrl} />
            <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
                <span className="line-clamp-2 break-words text-foreground text-ui leading-[1.125rem]">
                    {variation.label ?? fallback}
                </span>
                <span className="truncate text-meta text-muted-foreground">
                    {variation.sku ? <bdi dir="ltr">{variation.sku}</bdi> : null}
                </span>
            </span>
            <span className="flex w-24 shrink-0 flex-col items-end justify-center gap-0.5 text-end text-meta sm:w-28">
                {aside ?? (
                    <>
                        <PriceText price={variation.price} strike={variation.regularPrice} />
                        <StockText stock={variation.stock} quantity={variation.stockQuantity} />
                    </>
                )}
            </span>
        </>
    );
}

/** A loading row of the exact row height: thumbnail, two text lines, the price column. */
export function SkeletonRowBody() {
    return (
        <>
            <Skeleton className={cn(THUMB_CLASS, "bg-muted")} />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-3 w-3/5" />
                <Skeleton className="h-2.5 w-2/5" />
            </span>
            <span className="flex w-24 shrink-0 flex-col items-end gap-1.5 sm:w-28">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-2.5 w-10" />
            </span>
        </>
    );
}
