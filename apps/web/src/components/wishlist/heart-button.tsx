"use client";

import { cn } from "@raayti/shared";
import { Heart } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { rememberPendingFavorite, setFavorite } from "#/actions/lists";
import { useToast } from "#/components/ui/toast";
import { useFavorites } from "#/components/wishlist/favorites-provider";
import { usePathname, useRouter } from "#/lib/i18n/navigation";
import { favoriteIntent } from "#/lib/product-alerts";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/** How long the heart waits for the shopper to stop tapping before it saves the final state. */
export const HEART_SETTLE_MS = 800;

/**
 * The heart (add to / remove from "علاقه‌مندی‌ها"). Settle-then-persist: a tap flips the heart at
 * once, and only when the shopper stops tapping does one request go out — and none at all when they
 * ended where they started. A failed save snaps the heart back with a toast. A guest's tap is
 * remembered and the shopper is sent to sign in; the heart is applied right after.
 */
export function HeartButton({
    productId,
    name,
    variant = "overlay",
    className,
}: {
    productId: number;
    name: string;
    variant?: "overlay" | "plain";
    className?: string;
}) {
    const t = useTranslations("wishlist");
    const toast = useToast();
    const run = useActionRunner();
    const router = useRouter();
    const pathname = usePathname();
    const { signedIn, has, commit } = useFavorites();
    const committed = has(productId);
    const [pending, setPending] = useState<boolean | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const shown = pending ?? committed;

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    const persist = async (desired: boolean) => {
        timer.current = null;
        const intent = favoriteIntent(committed, desired);
        if (intent === null) {
            setPending(null);
            return;
        }
        const result = await run(() => setFavorite(productId, intent === "add"));
        if (result.ok) {
            commit(productId, result.data.on);
            setPending(null);
            toast({ tone: "success", title: result.data.on ? t("added", { name }) : t("removed", { name }) });
        } else {
            setPending(null);
            toast({ tone: "error", title: result.error });
        }
    };

    const onClick = async () => {
        if (!signedIn) {
            await rememberPendingFavorite(productId);
            router.push(routes.login.generate(undefined, { next: pathname }));
            return;
        }
        const desired = !shown;
        setPending(desired);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void persist(desired), HEART_SETTLE_MS);
    };

    return (
        <button
            type="button"
            onClick={() => void onClick()}
            aria-pressed={shown}
            aria-label={shown ? t("removeFrom", { name }) : t("addTo", { name })}
            title={shown ? t("inFavorites") : t("addToFavorites")}
            data-testid="heart"
            className={cn(
                "grid place-items-center rounded-full transition focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
                variant === "overlay"
                    ? "size-9 bg-surface/90 shadow-xs backdrop-blur hover:bg-surface"
                    : "size-10 border border-border bg-surface hover:bg-muted",
                className,
            )}
        >
            <Heart
                aria-hidden="true"
                className={cn(
                    "size-4.5 transition-transform",
                    shown ? "scale-110 fill-danger text-danger" : "text-muted-foreground",
                )}
            />
        </button>
    );
}
