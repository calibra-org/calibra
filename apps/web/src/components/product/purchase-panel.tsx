"use client";

import { cn } from "@raayti/shared";
import { Check, CircleAlert, CircleCheck, Clock, PackageX, ShoppingBag } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState, useTransition } from "react";

import { addToCart } from "#/actions/cart";
import { QuantityStepper } from "#/components/cart/quantity-stepper";
import { PriceBlock } from "#/components/money";
import { type ActiveAlertRef, ProductAlerts } from "#/components/product/product-alerts";
import { Button, buttonClass } from "#/components/ui/button";
import { useToast } from "#/components/ui/toast";
import { clampQuantity } from "#/lib/cart";
import { Link, useRouter } from "#/lib/i18n/navigation";
import type { AlertViewer } from "#/lib/product-alerts";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";
import {
    type AttributeLinkLike,
    chooseTerm,
    findVariation,
    initialSelection,
    isPurchasable,
    type Selection,
    variationAxes,
    viewAxis,
    type VariationLike,
} from "#/lib/variations";

export interface PanelVariation extends VariationLike {
    regular_price?: number | null;
    effective_price?: number | null;
    on_sale: boolean;
    imageMediaId?: number | null;
}

export interface AxisMeta {
    attributeId: number;
    name: string;
    displayType: string;
    terms: Record<number, string>;
    /** Swatch colours (`#rrggbb`) per term for `color_swatch` axes; missing → plain label button. */
    colors?: Record<number, string | null>;
}

type StockStatus = "in_stock" | "out_of_stock" | "on_backorder" | null | undefined;

const GUEST_VIEWER: AlertViewer = { signedIn: false, email: null };
const NO_ALERTS: ActiveAlertRef[] = [];

function StockLine({ status }: { status: StockStatus }) {
    const t = useTranslations("product");
    if (status === "out_of_stock") {
        return (
            <p className="flex items-center gap-2 text-sm font-semibold text-danger-ink">
                <PackageX aria-hidden="true" className="size-4.5" />
                {t("outOfStock")}
            </p>
        );
    }
    if (status === "on_backorder") {
        return (
            <p className="flex items-center gap-2 text-sm font-semibold text-warning-ink">
                <Clock aria-hidden="true" className="size-4.5" />
                {t("onBackorder")}
            </p>
        );
    }
    return (
        <p className="flex items-center gap-2 text-sm font-semibold text-success-ink">
            <CircleCheck aria-hidden="true" className="size-4.5" />
            {t("inStock")}
        </p>
    );
}

/**
 * Price, stock, variation picker, quantity, and add-to-cart for one product. Variation choice is
 * resolved client-side from the detail payload (pins + per-variation price and stock); an axis is
 * narrowed only by those above it (every colour stays open; choosing one drops a size it does not come
 * in), and struck-through terms always come with a line that says why. The cart itself is the API's, reached through
 * the `addToCart` server action: success shows a toast with a shortcut to the cart, a refusal
 * (out of stock, only N left, …) shows under the button in the shopper's language. On phones a
 * sticky bar keeps the price and the button in reach while scrolling.
 */
export function PurchasePanel({
    product,
    links,
    axesMeta,
    variations,
    viewer = GUEST_VIEWER,
    activeAlerts = NO_ALERTS,
    onVariationImage,
}: {
    product: {
        id: number;
        type: string;
        regular_price?: number | null;
        effective_price?: number | null;
        on_sale: boolean;
        stock_status?: StockStatus;
        sold_individually: boolean;
        external_url?: string | null;
    };
    links: AttributeLinkLike[];
    axesMeta: AxisMeta[];
    variations: PanelVariation[];
    /** Who is looking, for the back-in-stock / price-drop alert form. */
    viewer?: AlertViewer;
    /** The shopper's active alerts on this product (to show "we'll let you know"). */
    activeAlerts?: ActiveAlertRef[];
    onVariationImage?: (mediaId: number | null) => void;
}) {
    const t = useTranslations("product");
    const tc = useTranslations("common");
    const toast = useToast();
    const run = useActionRunner();
    const router = useRouter();
    const axes = useMemo(() => (product.type === "variable" ? variationAxes(links) : []), [product.type, links]);
    const [selection, setSelection] = useState<Selection>(() => initialSelection(axes));
    const [quantity, setQuantity] = useState(1);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [added, setAdded] = useState(false);

    const variation = axes.length > 0 ? (findVariation(variations, axes, selection) as PanelVariation | null) : null;
    const needsChoice = axes.length > 0 && variation === null;
    const missingAxes = axes.filter((axis) => selection[axis.attribute_id] === undefined);
    const stock: StockStatus = axes.length > 0 ? (variation?.stock_status as StockStatus) : product.stock_status;
    const effective = variation?.effective_price ?? product.effective_price;
    const regular = variation?.regular_price ?? product.regular_price;
    const onSale = variation ? variation.on_sale : product.on_sale;
    const canBuy = !needsChoice && stock !== "out_of_stock" && (variation === null || isPurchasable(variation));
    const maxQty = product.sold_individually ? 1 : 99;

    useEffect(() => {
        onVariationImage?.(variation?.imageMediaId ?? null);
    }, [variation, onVariationImage]);

    const add = () => {
        setError(null);
        startTransition(async () => {
            const result = await run(() =>
                addToCart({
                    productId: product.id,
                    variationId: variation?.id ?? null,
                    quantity: clampQuantity(quantity, product.sold_individually),
                }),
            );
            if (result.ok) {
                setAdded(true);
                toast({
                    tone: "success",
                    title: t("added"),
                    action: { label: t("viewCart"), onClick: () => router.push(routes.cart.generate()) },
                });
            } else {
                setError(result.error);
                if (result.retryable) toast({ tone: "error", title: result.error, action: { label: tc("retry"), onClick: add } });
            }
        });
    };

    if (product.type === "external" && product.external_url) {
        return (
            <div className="space-y-5">
                <PriceBlock effective={effective} regular={regular} onSale={onSale} size="lg" />
                <a
                    href={product.external_url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className={buttonClass("primary", "lg", "w-full")}
                >
                    {t("external")}
                </a>
            </div>
        );
    }

    let label = t("addToCart");
    if (pending) label = t("adding");
    else if (needsChoice)
        label =
            missingAxes.length === 1
                ? t("selectOption", { name: axesMeta.find((m) => m.attributeId === missingAxes[0]!.attribute_id)?.name ?? "" })
                : t("chooseOptions");
    else if (stock === "out_of_stock") label = t("outOfStock");

    const button = (
        <Button size="lg" className="w-full" onClick={add} loading={pending} disabled={!canBuy}>
            {!pending ? <ShoppingBag aria-hidden="true" className="size-5" /> : null}
            {label}
        </Button>
    );

    return (
        <div className="space-y-6">
            <div className="space-y-2">
                <PriceBlock effective={effective} regular={regular} onSale={onSale} size="lg" />
                {!needsChoice ? <StockLine status={stock} /> : null}
            </div>

            {axes.map((axis) => {
                const meta = axesMeta.find((m) => m.attributeId === axis.attribute_id);
                const { allowed, buyable, within } = viewAxis(variations, axes, axis, selection);
                const missing = axis.term_ids.filter((id) => !allowed.has(id));
                const inOther = within.length > 0 && missing.some((id) => buyable.has(id));
                const withinWords = within
                    .map((id) => axesMeta.find((m) => m.attributeId === id))
                    .map((m) => `${m?.name} ${m?.terms[selection[m.attributeId] ?? 0]}`)
                    .join("، ");
                const chosen = selection[axis.attribute_id];
                return (
                    <fieldset key={axis.attribute_id} className="space-y-2.5">
                        <legend className="text-sm text-muted-foreground">
                            {meta?.name}
                            {chosen !== undefined && meta?.terms[chosen] ? (
                                <bdi className="ms-1.5 font-semibold text-foreground">{meta.terms[chosen]}</bdi>
                            ) : null}
                        </legend>
                        <div className="flex flex-wrap gap-2">
                            {axis.term_ids.map((termId) => {
                                const termLabel = meta?.terms[termId] ?? String(termId);
                                const swatch = meta?.displayType === "color_swatch" ? (meta.colors?.[termId] ?? null) : null;
                                const active = chosen === termId;
                                const disabled = !allowed.has(termId);
                                return (
                                    <button
                                        key={termId}
                                        type="button"
                                        aria-pressed={active}
                                        disabled={disabled}
                                        title={disabled ? t("unavailable") : undefined}
                                        onClick={() => {
                                            setError(null);
                                            setAdded(false);
                                            setSelection((s) =>
                                                chooseTerm(variations, axes, s, axis.attribute_id, active ? undefined : termId),
                                            );
                                        }}
                                        className={cn(
                                            "relative inline-flex min-h-10 min-w-12 items-center justify-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium transition",
                                            active
                                                ? "border-accent-ink bg-accent-soft text-accent-ink ring-1 ring-accent-ink"
                                                : "border-border-strong bg-surface text-foreground hover:border-foreground/40",
                                            disabled &&
                                                "cursor-not-allowed border-dashed bg-muted text-muted-foreground line-through decoration-1 hover:border-border-strong",
                                        )}
                                    >
                                        {active ? <Check aria-hidden="true" strokeWidth={2.5} className="size-3.5" /> : null}
                                        {swatch ? (
                                            <span
                                                aria-hidden="true"
                                                data-swatch={swatch}
                                                className="size-4 shrink-0 rounded-full border border-border-strong"
                                                style={{ backgroundColor: swatch }}
                                            />
                                        ) : null}
                                        {termLabel}
                                    </button>
                                );
                            })}
                        </div>
                        {missing.length > 0 ? (
                            <p role="status" className="text-sm text-muted-foreground">
                                {inOther ? t("crossedIn", { within: withinWords }) : t("crossedSoldOut")}
                            </p>
                        ) : null}
                    </fieldset>
                );
            })}

            {canBuy ? (
                <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm text-muted-foreground" id="qty-label">
                        {t("quantity")}
                    </span>
                    <QuantityStepper
                        value={quantity}
                        max={maxQty}
                        onChange={(next) => setQuantity(Math.max(1, Math.min(maxQty, next)))}
                    />
                    {product.sold_individually ? (
                        <span className="text-xs text-muted-foreground">{t("soldIndividually")}</span>
                    ) : null}
                </div>
            ) : null}

            <div className="hidden space-y-3 md:block">
                {button}
                {added && !error ? (
                    <Link href={routes.cart.generate()} className={buttonClass("outline", "lg", "w-full")}>
                        {t("goToCart")}
                    </Link>
                ) : null}
            </div>

            {!needsChoice ? (
                <ProductAlerts
                    productId={product.id}
                    variationId={variation?.id ?? null}
                    stock={stock}
                    price={effective}
                    viewer={viewer}
                    active={activeAlerts}
                />
            ) : null}

            {error ? (
                <p
                    role="alert"
                    className="flex items-start gap-2 rounded-lg bg-danger-soft px-3.5 py-2.5 text-sm text-danger-ink"
                >
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    {error}
                </p>
            ) : null}

            <div className="fixed inset-x-0 bottom-[calc(3.9rem+env(safe-area-inset-bottom))] z-20 border-t border-border bg-raised/95 px-4 py-3 shadow-bar backdrop-blur-xl md:hidden">
                <div className="flex items-center gap-3">
                    <PriceBlock effective={effective} regular={regular} onSale={onSale} size="sm" className="shrink-0" />
                    <div className="min-w-0 flex-1">{button}</div>
                </div>
            </div>
        </div>
    );
}
