"use client";

import { BellRing, CircleAlert, CircleCheck, ExternalLink, ShoppingCart, TrendingDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { useLineQuantity } from "#/lib/client/use-cart";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { PriceBlock } from "../product/price-block";
import { ProductImage } from "../product/product-image";
import { Button } from "../ui/button";
import { StickyActionBar } from "../ui/layout";
import { QuantityStepper } from "../ui/quantity-stepper";
import { buttonClasses, FOCUS_RING } from "../ui/styles";

import { BUY_BOX, BUY_BOX_PRICE, BUY_BOX_ROWS, BUY_BOX_TOP } from "./product-frame";
import { usePurchase } from "./purchase";
import { OnlyLeft, StockLabel } from "./stock-label";

type CtaSize = "md" | "lg";

/** Every state of the CTA is as tall as its button, so nothing moves when the cart says the item is in it. */
const CTA_HEIGHT: Record<CtaSize, string> = { md: "h-11", lg: "h-12" };
/** The stepper's own box is 2px taller than the button of the same size. */
const STEPPER_BOX: Record<CtaSize, string> = { md: "h-11 p-px", lg: "h-12 p-px" };

/**
 * The one purchase control, in four states: an external "buy from the seller" link; the cart
 * stepper once the item is in the cart (with "view cart"); "notify me" when the choice is sold
 * out; otherwise "add to cart" — which, while a variant is missing, names it and nudges the picker.
 */
export function PurchaseCta({ size = "lg", compact = false }: { size?: CtaSize; compact?: boolean }) {
    const t = useTranslations("product");
    const ta = useTranslations("alerts");
    const { product, state, line, add, adding, firstMissing, openAlert, hasAlert } = usePurchase();

    if (product.type === "external" && product.external_url) {
        return (
            <a
                href={product.external_url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className={buttonClasses({ size, block: true })}
            >
                {t("external")}
                <ExternalLink aria-hidden="true" className="size-4" />
            </a>
        );
    }
    if (line) return <InCart line={line} size={size} compact={compact} />;
    if (!state.needsChoice && state.stock === "out_of_stock") {
        if (hasAlert("back_in_stock")) {
            return (
                <p
                    className={cn(
                        "flex w-full items-center justify-center gap-2 rounded-control bg-success-soft px-3 text-body font-bold text-success-ink",
                        CTA_HEIGHT[size],
                    )}
                >
                    <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
                    <span className="truncate">{ta("subscribedStock")}</span>
                </p>
            );
        }
        return (
            <Button
                variant="secondary"
                size={size}
                block
                onClick={() => openAlert("back_in_stock")}
                iconStart={<BellRing aria-hidden="true" className="size-5" />}
            >
                {ta("notifyStock")}
            </Button>
        );
    }
    let label = t("addToCart");
    if (state.needsChoice && firstMissing) label = t("selectOption", { name: firstMissing.name });
    return (
        <Button
            size={size}
            block
            loading={adding}
            onClick={() => void add()}
            data-testid="add-to-cart"
            iconStart={<ShoppingCart aria-hidden="true" className="size-5" />}
        >
            {adding ? t("adding") : label}
        </Button>
    );
}

function InCart({
    line,
    size,
    compact,
}: {
    line: NonNullable<ReturnType<typeof usePurchase>["line"]>;
    size: CtaSize;
    compact: boolean;
}) {
    const t = useTranslations("bazaar.pdp");
    const { product } = usePurchase();
    const quantity = useLineQuantity(line);
    const max = product.sold_individually ? 1 : (line.max_quantity ?? 99);
    return (
        <div className="flex w-full items-center gap-3" data-testid="in-cart">
            <QuantityStepper
                value={quantity.value}
                max={max}
                onChange={quantity.setValue}
                onRemove={() => void quantity.remove()}
                busy={quantity.isSyncing}
                size={size}
                label={product.name}
                className={STEPPER_BOX[size]}
            />
            <div className={cn("flex min-w-0 flex-col", compact && "max-lg:hidden")}>
                <span className="text-body-sm text-muted-foreground">{t("inYourCart")}</span>
                <ShopLink
                    href={routes.cart.generate()}
                    className={cn("text-body-sm font-bold text-accent-ink hover:underline", FOCUS_RING)}
                >
                    {t("viewCart")}
                </ShopLink>
            </div>
            {quantity.error ? (
                <p role="alert" className="sr-only">
                    {quantity.error}
                </p>
            ) : null}
        </div>
    );
}

/**
 * The stock of the current choice. While a variant is still to be chosen it is the product's own
 * (in stock as soon as one variant is), so the line never appears later and pushes the price down.
 */
export function StockLine({ className }: { className?: string }) {
    const { product, state, lowStockCount } = usePurchase();
    const stock = state.needsChoice ? product.stock_status : state.stock;
    return <StockLabel stock={stock} lowStockCount={state.needsChoice ? null : lowStockCount} className={className} />;
}

/** The add-to-cart refusal (out of stock, only N left…) in the shopper's language. */
export function PurchaseError({ className }: { className?: string }) {
    const { error } = usePurchase();
    if (!error) return null;
    return (
        <p
            role="alert"
            className={cn(
                "flex items-start gap-2 rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger-ink",
                className,
            )}
        >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {error}
        </p>
    );
}

/** The price for the current choice; sold out shows "unavailable" instead. */
export function PurchasePrice({
    size = "lg",
    align = "end",
    className,
}: {
    size?: "sm" | "md" | "lg";
    align?: "start" | "end";
    className?: string;
}) {
    const { state } = usePurchase();
    return (
        <PriceBlock
            effective={state.effective}
            regular={state.regular}
            onSale={state.onSale}
            soldOut={!state.needsChoice && state.stock === "out_of_stock"}
            size={size}
            align={align}
            className={className}
        />
    );
}

/** "Tell me when it gets cheaper" (or "we'll tell you" once subscribed). */
export function PriceDropLink({ className }: { className?: string }) {
    const ta = useTranslations("alerts");
    const { state, openAlert, hasAlert, product } = usePurchase();
    if (state.effective === null || state.needsChoice || product.type === "external") return null;
    if (hasAlert("price_drop")) {
        return (
            <p className={cn("flex items-center gap-1.5 text-body-sm text-success-ink", className)}>
                <CircleCheck aria-hidden="true" className="size-4" />
                {ta("subscribedPrice")}
            </p>
        );
    }
    return (
        <button
            type="button"
            onClick={() => openAlert("price_drop")}
            className={cn(
                "inline-flex items-center gap-1.5 rounded-control text-body-sm font-medium text-muted-foreground hover:text-accent-ink",
                FOCUS_RING,
                className,
            )}
        >
            <TrendingDown aria-hidden="true" className="size-4" />
            {ta("notifyPrice")}
        </button>
    );
}

/** How far down the screen (from its top) the end of the gallery row is when the buy box folds. */
const FOLD_LINE = 0.35;
/**
 * The watched area reaches this far below the screen, so "the row is further down" always counts as
 * inside it. Otherwise a jump from past the row to the top of the page, on a window too short to
 * show the row's end, would go from outside to outside and never be reported.
 */
const BELOW_SCREEN = 100_000;

/**
 * Whether the gallery row has scrolled off, so the buy box beside the details should stand on its
 * own (`moved` once that is known, so a page restored half way down is simply right, without playing
 * the change). The marker at the end of the row is 80px tall: the box folds when all of it has
 * passed the line and opens when all of it is back, so resting on the line never flickers.
 */
function useFolded(): { folded: boolean; moved: boolean } {
    const [state, setState] = useState({ folded: false, moved: false });
    useEffect(() => {
        const marker = document.querySelector("[data-buy-box-fold]");
        if (!marker) return;
        let first = true;
        let frame = 0;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry) return;
                const line = entry.rootBounds?.top ?? window.innerHeight * FOLD_LINE;
                const { top, bottom } = entry.boundingClientRect;
                const animate = !first;
                first = false;
                if (bottom <= line) setState({ folded: true, moved: animate });
                else if (top >= line) setState({ folded: false, moved: animate });
                if (!animate) frame = requestAnimationFrame(() => setState((now) => ({ ...now, moved: true })));
            },
            { rootMargin: `-${FOLD_LINE * 100}% 0px ${BELOW_SCREEN}px 0px`, threshold: [0, 1] },
        );
        observer.observe(marker);
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
        };
    }, []);
    return state;
}

/**
 * A part of the buy box that opens and closes. Its row grows from nothing to its content's own
 * height, all parts on one curve, so what sits below them glides in a single movement; the content
 * that leaves fades while the one that arrives is already coming in, so the box is never blank. Plain transitions: a shopper who turns back
 * half way reverses it from where it is.
 */
function Fold({ open, moved, children }: { open: boolean; moved: boolean; children: ReactNode }) {
    return (
        <div
            inert={!open}
            className={cn(
                "grid motion-reduce:transition-none",
                moved && "transition-[grid-template-rows] duration-500 ease-(--ease-morph)",
                open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
            )}
        >
            <div
                className={cn(
                    "min-h-0 overflow-hidden motion-reduce:transition-none",
                    moved && "transition-[opacity,scale,visibility] ease-out",
                    open ? "delay-75 duration-400" : "invisible scale-[0.97] opacity-0 duration-300",
                )}
            >
                {children}
            </div>
        </div>
    );
}

/**
 * The desktop buy box, one box for the whole page (sticky end column). Beside the gallery it shows
 * the stock, the service rows (warranty, delivery: server-rendered and passed in), the price, the
 * CTA, a refusal and the price-drop alert. Beside the details, where the gallery and the title are
 * gone, the services fold away and the product's photo and name open above the same price and CTA.
 */
export function BuyBox({ services, className }: { services?: ReactNode; className?: string }) {
    const t = useTranslations("bazaar.pdp");
    const { product, photo } = usePurchase();
    const { folded, moved } = useFolded();
    return (
        <section
            aria-label={t("buyBox")}
            className={cn(BUY_BOX, className)}
            data-testid="buy-box"
            data-folded={folded || undefined}
        >
            <Fold open={folded} moved={moved}>
                <div className="flex items-center gap-3 pb-3">
                    <div className="relative size-16 shrink-0 overflow-hidden rounded-card bg-surface">
                        <ProductImage src={photo} alt="" sizes="64px" />
                    </div>
                    <p className="line-clamp-2 text-body-sm font-medium text-foreground">
                        <bdi>{product.name}</bdi>
                    </p>
                </div>
            </Fold>
            <Fold open={!folded} moved={moved}>
                <div className={BUY_BOX_TOP}>
                    <StockLine />
                    {services ? <div className={BUY_BOX_ROWS}>{services}</div> : null}
                </div>
            </Fold>
            <PurchasePrice size="lg" className={cn("flex flex-col", BUY_BOX_PRICE)} />
            <div className="pt-4">
                <PurchaseCta size="lg" />
            </div>
            <PurchaseError className="mt-4" />
            <Fold open={!folded} moved={moved}>
                <div className="flex flex-col pt-4 empty:pt-0">
                    <PriceDropLink className="self-start" />
                </div>
            </Fold>
        </section>
    );
}

/**
 * The phone's sticky buy bar (replaces the bottom nav): the CTA at the start, the price at the end,
 * and an urgency/refusal row above.
 */
export function StickyBuyBar() {
    const { error, lowStockCount, state } = usePurchase();
    let above: ReactNode = null;
    if (error) above = <span className="text-danger-ink">{error}</span>;
    else if (lowStockCount !== null && state.stock !== "out_of_stock") above = <OnlyLeft count={lowStockCount} />;
    return (
        <StickyActionBar above={above}>
            <div className="min-w-0 flex-1">
                <PurchaseCta size="lg" compact />
            </div>
            <PurchasePrice size="md" className="shrink-0" />
        </StickyActionBar>
    );
}
