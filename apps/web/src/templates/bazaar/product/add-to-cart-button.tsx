"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { addToCart } from "#/actions/cart";
import { useCartAction } from "#/lib/client/use-cart";
import { cn } from "#/templates/bazaar/lib/cn";

import { Spinner } from "../ui/spinner";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

/**
 * Quick add from a card (`+` on mini cards, cart suggestions): one unit of a simple product through
 * the shared cart cache, with a toast. Only render it when `canQuickAdd(product)` — variable products
 * go to the product page for a variant.
 */
export function AddToCartButton({ productId, name, className }: { productId: number; name: string; className?: string }) {
    const t = useTranslations("bazaar.common");
    const toast = useToast();
    const add = useCartAction(addToCart);
    return (
        <button
            type="button"
            disabled={add.isPending}
            aria-label={t("addNamedToCart", { name })}
            onClick={async () => {
                const result = await add.run({ productId, variationId: null, quantity: 1 });
                toast(
                    result.ok ? { tone: "success", title: t("addedToCart", { name }) } : { tone: "error", title: result.error },
                );
            }}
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
