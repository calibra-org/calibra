"use client";

import {
    BellRing,
    CircleAlert,
    CircleCheck,
    Clock,
    ExternalLink,
    Flame,
    PackageX,
    ShoppingCart,
    TrendingDown,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { useLineQuantity } from "#/lib/client/use-cart";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { PriceBlock } from "../product/price-block";
import { ProductImage } from "../product/product-image";
import { Button } from "../ui/button";
import { StickyActionBar } from "../ui/layout";
import { QuantityStepper } from "../ui/quantity-stepper";
import { buttonClasses, FOCUS_RING } from "../ui/styles";

import { usePurchase } from "./purchase";

type CtaSize = "md" | "lg";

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
                <p className="flex h-12 w-full items-center justify-center gap-2 rounded-control bg-success-soft px-3 text-body font-bold text-success-ink">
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

/** In stock / backorder / sold out, plus "only N left" urgency when the API flags low stock. */
export function StockLine({ className }: { className?: string }) {
    const t = useTranslations("product");
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const { state, lowStockCount } = usePurchase();
    if (state.needsChoice) return null;
    let content: ReactNode;
    if (state.stock === "out_of_stock") {
        content = (
            <span className="flex items-center gap-1.5 text-danger-ink">
                <PackageX aria-hidden="true" className="size-4.5" />
                {t("outOfStock")}
            </span>
        );
    } else if (state.stock === "on_backorder") {
        content = (
            <span className="flex items-center gap-1.5 text-warning-ink">
                <Clock aria-hidden="true" className="size-4.5" />
                {t("onBackorder")}
            </span>
        );
    } else if (lowStockCount !== null) {
        content = (
            <span className="flex items-center gap-1.5 text-sale-ink">
                <Flame aria-hidden="true" className="size-4.5" />
                {tp("onlyLeft", { count: lowStockCount, formatted: formatNumber(lowStockCount, locale) })}
            </span>
        );
    } else {
        content = (
            <span className="flex items-center gap-1.5 text-success-ink">
                <CircleCheck aria-hidden="true" className="size-4.5" />
                {t("inStock")}
            </span>
        );
    }
    return <p className={cn("text-body-sm font-bold", className)}>{content}</p>;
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

/**
 * The desktop buy box (sticky end column): stock/urgency, the service rows (warranty, delivery —
 * server-rendered and passed in), the price, the CTA, a refusal, and the price-drop alert entry.
 */
export function BuyBox({ services, className }: { services?: ReactNode; className?: string }) {
    const t = useTranslations("bazaar.pdp");
    return (
        <section
            aria-label={t("buyBox")}
            className={cn("flex flex-col gap-4 rounded-tile border border-divider bg-surface p-4 xl:p-5", className)}
            data-testid="buy-box"
        >
            <StockLine />
            {services ? (
                <div className="flex flex-col divide-y divide-divider border-y border-divider first:border-t-0">{services}</div>
            ) : null}
            <PurchasePrice size="lg" />
            <PurchaseCta size="lg" />
            <PurchaseError />
            <PriceDropLink className="self-start" />
        </section>
    );
}

/**
 * The phone's sticky buy bar (replaces the bottom nav): the CTA at the start, the price at the end,
 * and an urgency/refusal row above.
 */
export function StickyBuyBar() {
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const { error, lowStockCount, state } = usePurchase();
    let above: ReactNode = null;
    if (error) above = <span className="text-danger-ink">{error}</span>;
    else if (lowStockCount !== null && state.stock !== "out_of_stock")
        above = (
            <span className="flex items-center gap-1.5 font-bold text-sale-ink">
                <Flame aria-hidden="true" className="size-4" />
                {tp("onlyLeft", { count: lowStockCount, formatted: formatNumber(lowStockCount, locale) })}
            </span>
        );
    return (
        <StickyActionBar above={above}>
            <div className="min-w-0 flex-1">
                <PurchaseCta size="lg" compact />
            </div>
            <PurchasePrice size="md" className="shrink-0" />
        </StickyActionBar>
    );
}

/**
 * Whether the main buy box has left the viewport (`false` until measured): the mini buy box beside
 * the tabs only appears then, so the first screen never shows two "add to cart" buttons.
 */
function useBuyBoxGone(): boolean {
    const [gone, setGone] = useState(false);
    useEffect(() => {
        const box = document.querySelector('[data-testid="buy-box"]');
        if (!box) return;
        const observer = new IntersectionObserver(([entry]) => setGone(!entry?.isIntersecting), { threshold: 0 });
        observer.observe(box);
        return () => observer.disconnect();
    }, []);
    return gone;
}

/**
 * The desktop side column's mini buy box next to the long sections (description, specs, reviews):
 * thumbnail, name, price and the same CTA, sticky under the header.
 */
export function MiniBuyBox({ image, className }: { image: string | null; className?: string }) {
    const { product } = usePurchase();
    const shown = useBuyBoxGone();
    return (
        <div
            inert={!shown}
            className={cn(
                "flex flex-col gap-3 rounded-tile border border-divider bg-surface p-4 transition-[opacity,translate] duration-250 ease-(--ease-out-expo)",
                !shown && "invisible translate-y-2 opacity-0",
                className,
            )}
        >
            <div className="flex items-center gap-3">
                <div className="relative size-16 shrink-0 overflow-hidden rounded-card bg-surface">
                    <ProductImage src={image} alt={product.name} sizes="64px" />
                </div>
                <p className="line-clamp-2 text-body-sm font-medium text-foreground">
                    <bdi>{product.name}</bdi>
                </p>
            </div>
            <PurchasePrice size="md" />
            <PurchaseCta size="md" />
        </div>
    );
}
