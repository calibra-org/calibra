import { EyeOff } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { type CardProduct, cardRating } from "#/lib/client/card-product";
import { offerEndsAt } from "#/lib/client/countdown";
import { formatNumber } from "#/lib/format";
import { productImageSrc } from "#/lib/product-image";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { canQuickAdd, isSoldOut, productHref } from "../lib/product";
import { Countdown } from "../ui/countdown";
import { ChevronForward } from "../ui/layout";
import { SoldMeter } from "../ui/meter";
import { FOCUS_RING } from "../ui/styles";

import { AddToCartButton } from "./add-to-cart-button";
import { HeartButton } from "./heart-button";
import { PriceBlock } from "./price-block";
import { ProductImage } from "./product-image";
import { Rating } from "./rating";
import { SampleMark } from "./sample-mark";

export type ProductCardVariant = "compact" | "grid" | "row" | "mini" | "ranked";

/** `next/image` `sizes` per variant — what each card's image actually renders at. */
export const CARD_IMAGE_SIZES: Record<ProductCardVariant, string> = {
    compact: "(min-width: 1024px) 168px, 152px",
    grid: "(min-width: 1280px) 22vw, (min-width: 1024px) 28vw, (min-width: 768px) 45vw, 50vw",
    row: "112px",
    mini: "64px",
    ranked: "64px",
};

interface ProductCardProps {
    product: CardProduct;
    /**
     * - `compact`: rail card (152px mobile / 168px desktop): image, 2-line name, price, optional countdown.
     * - `grid`: listing cell (hairline borders come from the parent grid): image with the deal label
     *   in its corner, name, rating (when the product has one), countdown, price; heart on hover/focus.
     * - `row`: mobile listing row: 112px image at the start, details at the end.
     * - `mini`: 64px image, name, price and a quick-add `+` (cart suggestions, added-to-cart).
     * - `ranked`: a big rank number + the mini layout (best-seller lists).
     */
    variant?: ProductCardVariant;
    /** Position for `ranked` (1-based). */
    rank?: number;
    /** Show the sale countdown when the product is a live deal (default: compact + grid). */
    showCountdown?: boolean;
    /** Eager-load the image (the first visible card of an LCP rail). */
    priority?: boolean;
    /** Show the wishlist heart (default: grid). */
    showHeart?: boolean;
    /** A short label over the image of a `compact` card (e.g. "Cheaper than when you viewed it"). */
    badge?: string;
    /** Marks the card as a recommended item (`data-rec-id`), for the click measurement of its widget. */
    recId?: number;
    /** "Not interested" on a personal recommendation (`compact` only, §8.2): a small button over the image. */
    dismiss?: { label: string; onDismiss: (productId: number) => void };
    className?: string;
}

/**
 * The one product card, five variants over the same parts (image, title, rating, price, countdown,
 * heart, quick add). The whole card is a link (stretched over the card) while the heart and `+`
 * buttons stay separately focusable above it. Prices and "on sale" come straight from the API.
 */
export function ProductCard({
    product,
    variant = "grid",
    rank,
    showCountdown,
    priority = false,
    showHeart,
    badge,
    recId,
    dismiss,
    className,
}: ProductCardProps) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    const name = product.name ?? "";
    const href = productHref(product);
    const soldOut = isSoldOut(product);
    const rating = cardRating(product);
    const endsAt = offerEndsAt(product);
    const deal = product.on_sale && Boolean(endsAt);
    /** A capped curated deal shows how much of its allocation is gone ("72% sold"). */
    const sold = product.deal?.sold_percent ?? null;
    const countdown = (showCountdown ?? (variant === "compact" || variant === "grid")) && deal;
    const heart = showHeart ?? variant === "grid";

    const title = (lines: string) => (
        <h3 className={cn("text-body-sm leading-6 font-medium text-foreground", lines)}>
            <ShopLink href={href} className={cn("rounded-[0.2rem] after:absolute after:inset-0 after:content-['']", FOCUS_RING)}>
                <bdi>{name}</bdi>
            </ShopLink>
        </h3>
    );
    const price = (size: "sm" | "md", reserveWas = false) => (
        <PriceBlock
            effective={product.effective_price}
            regular={product.regular_price}
            onSale={product.on_sale}
            soldOut={soldOut}
            size={size}
            reserveWas={reserveWas}
        />
    );
    const image = (box: string) => (
        <div className={cn("relative shrink-0 overflow-hidden rounded-card bg-surface", box, soldOut && "opacity-55 grayscale")}>
            <ProductImage src={productImageSrc(product)} alt="" sizes={CARD_IMAGE_SIZES[variant]} priority={priority} />
            {product.is_sample ? (
                <SampleMark
                    className={cn(
                        "absolute",
                        variant === "mini" || variant === "ranked" ? "start-1 bottom-1" : "start-3 bottom-3",
                    )}
                />
            ) : null}
        </div>
    );

    if (variant === "mini" || variant === "ranked") {
        return (
            <article className={cn("group pressable-row relative flex items-center gap-3 py-2", className)}>
                {variant === "ranked" && rank !== undefined ? (
                    <span
                        aria-hidden="true"
                        className="w-6 shrink-0 text-center text-display leading-none font-black text-accent-ink tabular-nums"
                    >
                        {formatNumber(rank, locale)}
                    </span>
                ) : null}
                {image("size-16")}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    {title("line-clamp-2")}
                    {variant === "mini" ? price("sm") : null}
                </div>
                {variant === "mini" ? (
                    canQuickAdd(product) ? (
                        <AddToCartButton productId={product.id} name={name} />
                    ) : (
                        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center text-muted-foreground">
                            <ChevronForward />
                        </span>
                    )
                ) : null}
            </article>
        );
    }

    if (variant === "row") {
        return (
            <article className={cn("group pressable-row relative flex gap-3 py-3", className)}>
                {image("size-28")}
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    {deal ? <span className="text-caption font-bold text-deal-ink">{t("specialOffer")}</span> : null}
                    {title("line-clamp-2")}
                    {rating ? <Rating average={rating.average} count={rating.count} /> : null}
                    <div className="mt-auto flex items-end justify-between gap-2">
                        {countdown ? <Countdown endsAt={endsAt} size="sm" /> : <span />}
                        {price("sm")}
                    </div>
                </div>
            </article>
        );
    }

    const compact = variant === "compact";
    return (
        <article
            className={cn(
                "group pressable-card relative flex h-full flex-col gap-2 bg-surface",
                compact ? "rounded-card p-2" : "p-3 hover:z-[1] hover:shadow-card-hover lg:p-4",
                className,
            )}
            data-rec-id={recId}
        >
            <div className="relative">
                {image("aspect-square w-full")}
                {compact && badge ? (
                    <span className="absolute start-1 top-1 max-w-[calc(100%-0.5rem)] truncate rounded-pill bg-surface/90 px-2 py-0.5 text-caption font-bold text-deal-ink shadow-xs">
                        {badge}
                    </span>
                ) : null}
                {compact && dismiss ? (
                    <button
                        type="button"
                        aria-label={dismiss.label}
                        title={dismiss.label}
                        onClick={() => dismiss.onDismiss(product.id)}
                        className={cn(
                            "absolute end-1 top-1 z-[2] grid size-7 place-items-center rounded-pill bg-surface/90 text-muted-foreground shadow-xs hover:text-foreground",
                            FOCUS_RING,
                        )}
                    >
                        <EyeOff aria-hidden="true" className="size-3.5" />
                    </button>
                ) : null}
                {!compact && deal ? (
                    <span className="absolute start-1 top-1 rounded-pill bg-surface/90 px-2 py-0.5 text-caption font-bold text-deal-ink shadow-xs">
                        {t("specialOffer")}
                    </span>
                ) : null}
                {heart ? (
                    <HeartButton
                        productId={product.id}
                        name={name}
                        className="absolute end-1 top-1 opacity-100 transition-opacity lg:pointer-fine:opacity-0 lg:pointer-fine:group-focus-within:opacity-100 lg:pointer-fine:group-hover:opacity-100"
                    />
                ) : null}
            </div>
            {title(compact ? "line-clamp-2 h-12" : "line-clamp-2 h-12 lg:line-clamp-3 lg:h-18")}
            {!compact && rating ? <Rating average={rating.average} count={rating.count} /> : null}
            <div className="mt-auto flex flex-col items-stretch gap-1.5">
                {countdown ? <Countdown endsAt={endsAt} size="sm" className="self-end" /> : null}
                {sold !== null && !soldOut ? <SoldMeter percent={sold} /> : null}
                {price(compact ? "sm" : "md", true)}
            </div>
        </article>
    );
}
