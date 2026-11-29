"use client";

import { Heart } from "lucide-react";
import { useTranslations } from "next-intl";

import { useFavorite } from "#/lib/client/use-favorites";
import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

/**
 * The wishlist heart, on the shared `useFavorite` hook (settle-then-persist: taps flip at once, one
 * request when the shopper stops; guests are sent to sign in and the heart is applied after).
 * `icon`: a bare 40px icon button (PDP action rail); `overlay`: a small surface disc on a card
 * image.
 */
export function HeartButton({
    productId,
    name,
    variant = "overlay",
    className,
}: {
    productId: number;
    name: string;
    variant?: "icon" | "overlay";
    className?: string;
}) {
    const t = useTranslations("wishlist");
    const toast = useToast();
    const { on, toggle } = useFavorite(productId, (outcome) => {
        if (outcome.ok) toast({ tone: "success", title: outcome.on ? t("added", { name }) : t("removed", { name }) });
        else toast({ tone: "error", title: outcome.error });
    });
    return (
        <button
            type="button"
            onClick={() => void toggle()}
            aria-pressed={on}
            aria-label={on ? t("removeFrom", { name }) : t("addTo", { name })}
            title={on ? t("inFavorites") : t("addToFavorites")}
            data-testid="heart"
            className={cn(
                "relative z-10 grid shrink-0 place-items-center rounded-full transition-colors",
                FOCUS_RING,
                variant === "overlay"
                    ? "size-8 bg-surface/90 text-muted-foreground shadow-xs hover:text-foreground"
                    : "size-10 text-foreground hover:bg-muted",
                className,
            )}
        >
            <Heart
                aria-hidden="true"
                className={cn("size-5 transition-transform motion-safe:active:scale-90", on && "fill-sale text-sale")}
            />
        </button>
    );
}
