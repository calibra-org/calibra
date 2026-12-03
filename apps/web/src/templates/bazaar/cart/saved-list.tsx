"use client";

import { Bookmark, CircleAlert, ShoppingCart, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { useMoney } from "#/components/money";
import { snapshotLabels } from "#/lib/cart";
import { useCartActions } from "#/lib/client/use-cart";
import type { CartSavedItem } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";
import { savedPriceChange, savedRowState } from "#/lib/saved-items";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { ProductImage } from "../product/product-image";
import { Amount } from "../ui/amount";
import { Button, ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { Notice } from "../ui/notice";
import { Spinner } from "../ui/spinner";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

/**
 * "Buy later" — the cart's save-for-later list as a grid of compact tiles (two columns on phones).
 * Each tile shows today's price, the change since it was saved, and live stock; "move to cart"
 * always moves at today's price and the API re-checks stock (a refusal shows on the tile).
 */
export function SavedList({ items, onMoved }: { items: CartSavedItem[]; onMoved: () => void }) {
    const t = useTranslations("cart");
    const tb = useTranslations("bazaar.cart");
    const locale = useLocale();
    if (items.length === 0) {
        return (
            <EmptyState
                icon={Bookmark}
                title={t("nextEmpty")}
                body={t("nextEmptyBody")}
                action={
                    <ButtonLink href={routes.products.generate()} variant="outline">
                        {t("continue")}
                    </ButtonLink>
                }
            />
        );
    }
    return (
        <section aria-label={t("tabNext")} className="space-y-3">
            <div className="flex items-baseline justify-between gap-3">
                <p className="text-body-sm text-muted-foreground">{t("nextHint")}</p>
                <span className="shrink-0 text-body-sm text-muted-foreground">
                    {tb("itemCount", { count: items.length, formatted: formatNumber(items.length, locale) })}
                </span>
            </div>
            <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-tile border border-divider bg-divider md:grid-cols-3 xl:grid-cols-4">
                {items.map((item) => (
                    <SavedTile key={item.id} item={item} onMoved={onMoved} />
                ))}
            </ul>
        </section>
    );
}

function SavedTile({ item, onMoved }: { item: CartSavedItem; onMoved: () => void }) {
    const t = useTranslations("cart");
    const locale = useLocale();
    const toast = useToast();
    const { format } = useMoney();
    const actions = useCartActions();
    const [busy, setBusy] = useState<"move" | "remove" | null>(null);
    const [error, setError] = useState<string | null>(null);
    const state = savedRowState(item);
    const change = savedPriceChange(item);
    const labels = snapshotLabels(item.attributes_snapshot);
    const name = item.name ?? "";
    const href = routes.product.generate({ slug: item.product_id });
    const blocked = state.kind === "outOfStock" || state.kind === "unavailable";

    const move = async (quantity?: number) => {
        setBusy("move");
        const result = await actions.moveSavedToCart.run(item.id, quantity);
        setBusy(null);
        if (!result.ok) {
            setError(result.error);
            return;
        }
        setError(null);
        toast({
            tone: "success",
            title: t("movedToCart", { name }),
            description: change ? t("movedAtToday", { price: format(change.to) }) : undefined,
        });
        onMoved();
    };

    const remove = async () => {
        setBusy("remove");
        const result = await actions.removeSaved.run(item.id);
        setBusy(null);
        if (result.ok) toast({ tone: "info", title: t("savedRemoved", { name }) });
        else setError(result.error);
    };

    return (
        <li data-testid="saved-row" className={cn("flex flex-col gap-2 bg-surface p-3", busy === "remove" && "opacity-50")}>
            <ShopLink
                href={href}
                tabIndex={-1}
                aria-hidden="true"
                className={cn("relative block aspect-square w-full", blocked && "opacity-50 grayscale")}
            >
                <ProductImage src={item.image} alt={name} sizes="(min-width: 1280px) 22vw, (min-width: 768px) 30vw, 46vw" />
            </ShopLink>
            <ShopLink
                href={href}
                className={cn("line-clamp-2 h-[2lh] text-body-sm font-medium text-foreground hover:text-accent-ink", FOCUS_RING)}
            >
                {name}
            </ShopLink>
            {labels.length > 0 ? <p className="truncate text-caption text-muted-foreground">{labels.join(" · ")}</p> : null}
            <div className="flex min-h-6 items-center justify-end">
                {item.current_price !== null ? (
                    <Amount value={item.current_price} size="sm" className="text-foreground" />
                ) : (
                    <span className="text-body-sm text-muted-foreground">{t("issueUnavailable")}</span>
                )}
            </div>
            {state.kind === "outOfStock" ? (
                <Notice plain live={false} tone="danger">
                    {t("savedSoldOutBody")}
                </Notice>
            ) : null}
            {state.kind === "unavailable" ? (
                <Notice plain live={false} tone="danger">
                    {t("savedUnavailableBody")}
                </Notice>
            ) : null}
            {change && !blocked ? (
                <Notice plain live={false} tone={change.to < change.from ? "success" : "warning"}>
                    {change.to < change.from ? t("savedCheaper") : t("savedPricier")}
                </Notice>
            ) : null}
            {error ? (
                <p role="alert" className="flex items-start gap-1.5 text-caption text-danger-ink">
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    {error}
                </p>
            ) : null}
            <div className="mt-auto flex items-center gap-1.5 pt-1">
                {blocked ? null : (
                    <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 border-accent-ink/40 text-accent-ink"
                        onClick={() => void move(state.kind === "fewerLeft" ? state.available : undefined)}
                        loading={busy === "move"}
                        disabled={busy !== null}
                        iconStart={<ShoppingCart aria-hidden="true" className="size-4" />}
                    >
                        {state.kind === "fewerLeft"
                            ? t("moveCount", { count: state.available, formatted: formatNumber(state.available, locale) })
                            : t("moveToCart")}
                    </Button>
                )}
                <button
                    type="button"
                    onClick={() => void remove()}
                    disabled={busy !== null}
                    aria-label={t("removeSaved", { name })}
                    className={cn(
                        "grid size-8 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-danger-soft hover:text-danger-ink disabled:opacity-40",
                        blocked && "ms-auto",
                        FOCUS_RING,
                    )}
                >
                    {busy === "remove" ? <Spinner className="size-4" /> : <Trash2 aria-hidden="true" className="size-4" />}
                </button>
            </div>
        </li>
    );
}
