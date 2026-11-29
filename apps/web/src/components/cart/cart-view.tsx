"use client";

import { cn } from "@calibra/shared";
import { Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { removeCartLine, updateCartLine } from "#/actions/cart";
import { CouponForm } from "#/components/cart/coupon-form";
import { Totals } from "#/components/cart/totals";
import { Price } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { buttonClass } from "#/components/ui/button";
import { EmptyState, Notice } from "#/components/ui/misc";
import { cartItemCount, snapshotLabels } from "#/lib/cart";
import type { Cart, CartLine } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

function LineRow({
    line,
    onCart,
    onError,
}: {
    line: CartLine;
    onCart: (cart: Cart) => void;
    onError: (message: string) => void;
}) {
    const t = useTranslations("cart");
    const tp = useTranslations("product");
    const locale = useLocale();
    const [pending, startTransition] = useTransition();
    const run = (task: () => Promise<{ ok: true; data: Cart } | { ok: false; error: string }>) =>
        startTransition(async () => {
            const result = await task();
            if (result.ok) onCart(result.data);
            else onError(result.error);
        });
    const labels = snapshotLabels(line.attributes_snapshot);
    return (
        <li className={cn("flex gap-4 py-5 transition", pending && "opacity-60")} aria-busy={pending || undefined}>
            <div className="relative size-24 shrink-0 overflow-hidden rounded-2xl border border-border bg-muted sm:size-28">
                <ProductImage src={line.image} alt={line.name ?? ""} sizes="112px" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="line-clamp-2 font-semibold text-foreground">{line.name}</p>
                        {labels.length > 0 ? <p className="mt-1 text-xs text-muted-foreground">{labels.join(" · ")}</p> : null}
                    </div>
                    <button
                        type="button"
                        onClick={() => run(() => removeCartLine(line.id))}
                        aria-label={t("removeItem", { name: line.name ?? "" })}
                        className="grid size-9 shrink-0 place-items-center rounded-xl text-muted-foreground transition hover:bg-danger-soft hover:text-danger"
                    >
                        <Trash2 aria-hidden="true" className="size-4.5" />
                    </button>
                </div>
                <div className="mt-auto flex items-center justify-between gap-3">
                    <div className="flex items-center rounded-xl border border-border">
                        <button
                            type="button"
                            disabled={line.quantity <= 1}
                            onClick={() => run(() => updateCartLine(line.id, line.quantity - 1))}
                            aria-label={tp("decrease")}
                            className="grid size-9 place-items-center disabled:opacity-40"
                        >
                            <Minus aria-hidden="true" className="size-4" />
                        </button>
                        <output aria-live="polite" className="w-8 text-center text-sm font-bold tabular-nums">
                            {formatNumber(line.quantity, locale)}
                        </output>
                        <button
                            type="button"
                            onClick={() => run(() => updateCartLine(line.id, line.quantity + 1))}
                            aria-label={tp("increase")}
                            className="grid size-9 place-items-center"
                        >
                            <Plus aria-hidden="true" className="size-4" />
                        </button>
                    </div>
                    <p className="text-end">
                        <span className="block text-xs text-muted-foreground">{t("unitPrice")}</span>
                        <Price value={line.price} className="font-extrabold text-foreground" />
                    </p>
                </div>
            </div>
        </li>
    );
}

/**
 * The cart: lines with quantity steppers and remove, discount codes, and the API-computed summary.
 * Every change round-trips to the API and the returned cart replaces local state, so the numbers on
 * screen are always the server's.
 */
export function CartView({ initial }: { initial: Cart | null }) {
    const t = useTranslations("cart");
    const locale = useLocale();
    const [cart, setCart] = useState<Cart | null>(initial);
    const [error, setError] = useState<string | null>(null);
    const onCart = (next: Cart) => {
        setError(null);
        setCart(next);
    };

    if (!cart || cart.items.length === 0) {
        return (
            <EmptyState
                icon={<ShoppingCart aria-hidden="true" className="size-8" />}
                title={t("empty")}
                body={t("emptyBody")}
                action={
                    <Link href="/products" className={buttonClass()}>
                        {t("continue")}
                    </Link>
                }
            />
        );
    }

    const selectedRate = cart.shipping_rates.find((r) => r.selected);
    return (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <section aria-label={t("title")} className="rounded-(--radius-card) border border-border bg-surface px-5 sm:px-6">
                <ul className="divide-y divide-border">
                    {cart.items.map((line) => (
                        <LineRow key={line.id} line={line} onCart={onCart} onError={setError} />
                    ))}
                </ul>
            </section>
            <aside className="space-y-4 lg:sticky lg:top-28 lg:self-start">
                {error ? <Notice tone="danger">{error}</Notice> : null}
                <div className="space-y-5 rounded-(--radius-card) border border-border bg-surface p-5 shadow-(--shadow-card) sm:p-6">
                    <div className="flex items-baseline justify-between">
                        <h2 className="text-lg font-extrabold text-foreground">{t("summary")}</h2>
                        <span className="text-sm text-muted-foreground">{t("itemCount", { count: cartItemCount(cart) })}</span>
                    </div>
                    <CouponForm cart={cart} onCart={onCart} />
                    <Totals
                        totals={cart.totals}
                        shippingKnown={Boolean(selectedRate)}
                        showShipping={cart.totals.needs_shipping}
                    />
                    <Link href="/checkout" className={buttonClass("primary", "lg", "w-full")}>
                        {t("checkout")}
                    </Link>
                    <Link href="/products" className="block text-center text-sm font-semibold text-accent hover:underline">
                        {t("continue")}
                    </Link>
                </div>
                <span className="sr-only" aria-live="polite">
                    {formatNumber(cartItemCount(cart), locale)}
                </span>
            </aside>
        </div>
    );
}
