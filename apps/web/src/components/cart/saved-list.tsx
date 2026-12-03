"use client";

import { cn } from "@raayti/shared";
import { Bookmark, CircleAlert, ShoppingCart, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { type CartResult, moveSavedToCart, removeSaved } from "#/actions/cart";
import { Price, useMoney } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Button, Spinner } from "#/components/ui/button";
import { EmptyState, Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { snapshotLabels } from "#/lib/cart";
import type { Cart, CartSavedItem } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { savedPriceChange, savedRowState } from "#/lib/saved-items";
import { useActionRunner } from "#/lib/use-action";

/**
 * "خرید بعدی" — the cart's save-for-later list. Each row shows the live stock and the price change
 * since it was saved, and moves back with "انتقال به سبد" (always at today's price; the API re-checks
 * stock and refuses with a reason the row then shows). Removing a row asks nothing — it's a list.
 */
export function SavedList({
    items,
    onCart,
    onMoved,
}: {
    items: CartSavedItem[];
    onCart: (cart: Cart) => void;
    onMoved: () => void;
}) {
    const t = useTranslations("cart");
    if (items.length === 0) {
        return <EmptyState icon={<Bookmark aria-hidden="true" />} title={t("nextEmpty")} body={t("nextEmptyBody")} />;
    }
    return (
        <section aria-labelledby="cart-tab-next" className="rounded-xl border border-border bg-surface px-4 shadow-card sm:px-5">
            <p className="border-b border-border py-3 text-sm text-muted-foreground">{t("nextHint")}</p>
            <ul className="divide-y divide-border">
                {items.map((item) => (
                    <SavedRow key={item.id} item={item} onCart={onCart} onMoved={onMoved} />
                ))}
            </ul>
        </section>
    );
}

function SavedRow({ item, onCart, onMoved }: { item: CartSavedItem; onCart: (cart: Cart) => void; onMoved: () => void }) {
    const t = useTranslations("cart");
    const locale = useLocale();
    const toast = useToast();
    const run = useActionRunner();
    const { format } = useMoney();
    const [busy, setBusy] = useState<"move" | "remove" | null>(null);
    const [error, setError] = useState<string | null>(null);
    const state = savedRowState(item);
    const change = savedPriceChange(item);
    const labels = snapshotLabels(item.attributes_snapshot);
    const href = routes.product.generate({ slug: item.product_id });

    const settle = (result: CartResult, onSuccess: () => void) => {
        if (result.ok) {
            setError(null);
            onCart(result.data);
            onSuccess();
            return;
        }
        if (result.cart) onCart(result.cart);
        setError(result.error);
    };

    const move = async (quantity?: number) => {
        setBusy("move");
        const result = await run(() => moveSavedToCart(item.id, quantity));
        setBusy(null);
        settle(result, () => {
            toast({
                tone: "success",
                title: t("movedToCart", { name: item.name ?? "" }),
                body: change ? t("movedAtToday", { price: format(change.to) }) : undefined,
            });
            onMoved();
        });
    };

    const remove = async () => {
        setBusy("remove");
        const result = await run(() => removeSaved(item.id));
        setBusy(null);
        settle(result, () => toast({ tone: "info", title: t("savedRemoved", { name: item.name ?? "" }) }));
    };

    const blocked = state.kind === "outOfStock" || state.kind === "unavailable";
    return (
        <li className="py-5" data-testid="saved-row">
            <div className={cn("flex gap-3.5 sm:gap-5", busy === "remove" && "opacity-50")}>
                <Link
                    href={href}
                    className={cn(
                        "relative size-22 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-28",
                        blocked && "opacity-50 grayscale",
                    )}
                >
                    <ProductImage src={item.image} alt={item.name ?? ""} sizes="112px" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                            <Link
                                href={href}
                                className="line-clamp-2 text-sm leading-6 font-semibold text-foreground hover:text-accent-ink"
                            >
                                {item.name}
                            </Link>
                            {labels.length > 0 ? <p className="text-xs text-muted-foreground">{labels.join(" · ")}</p> : null}
                            <p className="text-xs text-muted-foreground">
                                {t("savedQuantity", { count: item.quantity, formatted: formatNumber(item.quantity, locale) })}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => void remove()}
                            disabled={busy !== null}
                            aria-label={t("removeSaved", { name: item.name ?? "" })}
                            className="-me-1.5 -mt-1 grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-danger-soft hover:text-danger-ink disabled:opacity-40"
                        >
                            {busy === "remove" ? <Spinner /> : <Trash2 aria-hidden="true" className="size-4.5" />}
                        </button>
                    </div>
                    <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-1">
                        {blocked ? null : (
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void move()}
                                loading={busy === "move"}
                                disabled={busy !== null || state.kind === "fewerLeft"}
                            >
                                <ShoppingCart aria-hidden="true" className="size-4" />
                                {t("moveToCart")}
                            </Button>
                        )}
                        <p className="ms-auto text-end leading-tight">
                            <span className="block text-2xs text-muted-foreground">{t("unitPrice")}</span>
                            {item.current_price !== null ? (
                                <Price value={item.current_price} split className="text-base font-extrabold text-foreground" />
                            ) : (
                                <span className="text-sm text-muted-foreground">—</span>
                            )}
                        </p>
                    </div>
                </div>
            </div>
            <div className="mt-3 space-y-2 empty:hidden">
                {state.kind === "outOfStock" ? (
                    <Notice tone="danger" live={false} title={t("issueOutOfStock")}>
                        {t("savedSoldOutBody")}
                    </Notice>
                ) : null}
                {state.kind === "unavailable" ? (
                    <Notice tone="danger" live={false} title={t("issueUnavailable")}>
                        {t("savedUnavailableBody")}
                    </Notice>
                ) : null}
                {state.kind === "fewerLeft" ? (
                    <Notice
                        tone="warning"
                        live={false}
                        title={t("issueOverStock", {
                            available: state.available,
                            formatted: formatNumber(state.available, locale),
                        })}
                        action={
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void move(state.available)}
                                loading={busy === "move"}
                            >
                                {t("moveCount", { count: state.available, formatted: formatNumber(state.available, locale) })}
                            </Button>
                        }
                    />
                ) : null}
                {change && !blocked ? (
                    <Notice
                        tone={change.to < change.from ? "success" : "warning"}
                        live={false}
                        title={change.to < change.from ? t("savedCheaper") : t("savedPricier")}
                    >
                        {t("issuePriceBody", { from: format(change.from), to: format(change.to) })}
                    </Notice>
                ) : null}
                {error ? (
                    <p role="alert" className="flex items-start gap-1.5 text-sm text-danger-ink">
                        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                        {error}
                    </p>
                ) : null}
            </div>
        </li>
    );
}
