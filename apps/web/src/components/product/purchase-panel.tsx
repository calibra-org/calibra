"use client";

import { cn } from "@calibra/shared";
import { CheckCircle2, Minus, Plus, ShoppingBag } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState, useTransition } from "react";

import { addToCart } from "#/actions/cart";
import { PriceBlock } from "#/components/money";
import { Button, buttonClass } from "#/components/ui/button";
import { Badge, Notice } from "#/components/ui/misc";
import { clampQuantity } from "#/lib/cart";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import {
    type AttributeLinkLike,
    availableTerms,
    findVariation,
    initialSelection,
    isPurchasable,
    type Selection,
    variationAxes,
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
}

type StockStatus = "in_stock" | "out_of_stock" | "on_backorder" | null | undefined;

function StockLine({ status }: { status: StockStatus }) {
    const t = useTranslations("product");
    if (status === "out_of_stock") return <Badge tone="danger">{t("outOfStock")}</Badge>;
    if (status === "on_backorder") return <Badge tone="warning">{t("onBackorder")}</Badge>;
    return <Badge tone="success">{t("inStock")}</Badge>;
}

/**
 * Price, stock, variation picker, quantity, and add-to-cart for one product. Variation choice is
 * resolved client-side from the detail payload (pins + per-variation price and stock); the cart
 * itself is the API's, reached through the `addToCart` server action. On phones a sticky bar keeps
 * the price and the button in reach while scrolling.
 */
export function PurchasePanel({
    product,
    links,
    axesMeta,
    variations,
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
    onVariationImage?: (mediaId: number | null) => void;
}) {
    const t = useTranslations("product");
    const locale = useLocale();
    const axes = useMemo(() => (product.type === "variable" ? variationAxes(links) : []), [product.type, links]);
    const [selection, setSelection] = useState<Selection>(() => initialSelection(axes));
    const [quantity, setQuantity] = useState(1);
    const [pending, startTransition] = useTransition();
    const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

    const variation = axes.length > 0 ? (findVariation(variations, axes, selection) as PanelVariation | null) : null;
    const needsChoice = axes.length > 0 && variation === null;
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
        setFeedback(null);
        startTransition(async () => {
            const result = await addToCart({
                productId: product.id,
                variationId: variation?.id ?? null,
                quantity: clampQuantity(quantity, product.sold_individually),
            });
            setFeedback(result.ok ? { ok: true, message: t("added") } : { ok: false, message: result.error });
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

    const button = (
        <Button size="lg" className="w-full" onClick={add} loading={pending} disabled={!canBuy}>
            {!pending ? <ShoppingBag aria-hidden="true" className="size-5" /> : null}
            {pending
                ? t("adding")
                : needsChoice
                  ? t("chooseOptions")
                  : stock === "out_of_stock"
                    ? t("outOfStock")
                    : t("addToCart")}
        </Button>
    );

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <PriceBlock effective={effective} regular={regular} onSale={onSale} size="lg" />
                {!needsChoice ? <StockLine status={stock} /> : null}
            </div>

            {axes.map((axis) => {
                const meta = axesMeta.find((m) => m.attributeId === axis.attribute_id);
                const allowed = availableTerms(variations, axis, selection);
                const chosen = selection[axis.attribute_id];
                return (
                    <fieldset key={axis.attribute_id} className="space-y-2.5">
                        <legend className="text-sm font-bold text-foreground">
                            {meta?.name}
                            {chosen !== undefined && meta?.terms[chosen] ? (
                                <span className="ms-2 font-normal text-muted-foreground">{meta.terms[chosen]}</span>
                            ) : null}
                        </legend>
                        <div className="flex flex-wrap gap-2">
                            {axis.term_ids.map((termId) => {
                                const label = meta?.terms[termId] ?? String(termId);
                                const active = chosen === termId;
                                const disabled = !allowed.has(termId);
                                return (
                                    <button
                                        key={termId}
                                        type="button"
                                        aria-pressed={active}
                                        disabled={disabled}
                                        onClick={() =>
                                            setSelection((s) => ({ ...s, [axis.attribute_id]: active ? undefined : termId }))
                                        }
                                        className={cn(
                                            "min-w-12 rounded-xl border-2 px-3.5 py-2 text-sm font-semibold transition",
                                            active
                                                ? "border-accent bg-accent-soft text-accent"
                                                : "border-border bg-background text-foreground hover:border-accent/60",
                                            disabled && "cursor-not-allowed line-through opacity-40",
                                        )}
                                    >
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    </fieldset>
                );
            })}

            <div className="flex items-center gap-3">
                <span className="text-sm font-bold text-foreground" id="qty-label">
                    {t("quantity")}
                </span>
                <div
                    role="group"
                    aria-labelledby="qty-label"
                    className="flex items-center rounded-2xl border border-border bg-background"
                >
                    <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        disabled={quantity <= 1}
                        aria-label={t("decrease")}
                        className="grid size-11 place-items-center text-foreground disabled:opacity-40"
                    >
                        <Minus aria-hidden="true" className="size-4" />
                    </button>
                    <output aria-live="polite" className="w-10 text-center font-bold tabular-nums">
                        {formatNumber(quantity, locale)}
                    </output>
                    <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                        disabled={quantity >= maxQty}
                        aria-label={t("increase")}
                        className="grid size-11 place-items-center text-foreground disabled:opacity-40"
                    >
                        <Plus aria-hidden="true" className="size-4" />
                    </button>
                </div>
                {product.sold_individually ? (
                    <span className="text-xs text-muted-foreground">{t("soldIndividually")}</span>
                ) : null}
            </div>

            <div className="hidden md:block">{button}</div>

            {feedback ? (
                <Notice tone={feedback.ok ? "success" : "danger"} className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2">
                        {feedback.ok ? <CheckCircle2 aria-hidden="true" className="size-4.5 text-success" /> : null}
                        {feedback.message}
                    </span>
                    {feedback.ok ? (
                        <Link href="/cart" className="font-bold text-accent underline-offset-4 hover:underline">
                            {t("viewCart")}
                        </Link>
                    ) : null}
                </Notice>
            ) : null}

            <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 border-t border-border bg-background/95 px-4 py-3 backdrop-blur-xl md:hidden">
                <div className="flex items-center gap-3">
                    <PriceBlock
                        effective={effective}
                        regular={regular}
                        onSale={onSale}
                        size="sm"
                        className="flex-col items-start gap-0"
                    />
                    <div className="flex-1">{button}</div>
                </div>
            </div>
        </div>
    );
}
