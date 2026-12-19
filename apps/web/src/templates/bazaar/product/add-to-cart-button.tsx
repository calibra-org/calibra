"use client";

import { Plus, ShoppingCart } from "lucide-react";
import { useTranslations } from "next-intl";

import { useAddToCart } from "#/lib/client/use-cart";
import { cn } from "#/templates/bazaar/lib/cn";

import { Spinner } from "../ui/spinner";
import { buttonClasses, FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

/**
 * Quick add: one unit of a simple product through the shared cart cache, with a toast. `icon` (the
 * default) is the round `+` of mini cards and cart suggestions; `labelled` is a primary button with
 * a cart icon and «افزودن به سبد» (a blog pick's buy row), a spinner in place of the icon while it
 * adds. Only render it when `canQuickAdd(product)` — variable products go to the product page for a
 * variant.
 */
export function AddToCartButton({
    productId,
    name,
    variant = "icon",
    className,
}: {
    productId: number;
    name: string;
    variant?: "icon" | "labelled";
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const toast = useToast();
    const add = useAddToCart();
    const onClick = async () => {
        const result = await add.run({ productId, variationId: null, quantity: 1 });
        toast(result.ok ? { tone: "success", title: t("addedToCart", { name }) } : { tone: "error", title: result.error });
    };
    if (variant === "labelled") {
        return (
            <button
                type="button"
                disabled={add.isPending}
                aria-busy={add.isPending || undefined}
                onClick={onClick}
                className={cn(buttonClasses({ variant: "primary", size: "md" }), "relative z-10", className)}
            >
                {add.isPending ? <Spinner className="size-4.5" /> : <ShoppingCart aria-hidden="true" className="size-4.5" />}
                {t("addToCart")}
            </button>
        );
    }
    return (
        <button
            type="button"
            disabled={add.isPending}
            aria-label={t("addNamedToCart", { name })}
            onClick={onClick}
            className={cn(
                "relative z-10 grid size-8 shrink-0 place-items-center rounded-full border border-accent-ink/30 text-accent-ink transition-colors hover:bg-accent-soft disabled:opacity-60",
                FOCUS_RING,
                className,
            )}
        >
            {add.isPending ? <Spinner className="size-4" /> : <Plus aria-hidden="true" className="size-4.5" />}
        </button>
    );
}
