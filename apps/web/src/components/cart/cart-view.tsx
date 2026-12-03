"use client";

import { ArrowLeft, ArrowRight, LockKeyhole, ShieldCheck, ShoppingBag, Truck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";

import { addToCart } from "#/actions/cart";
import { CartLine } from "#/components/cart/cart-line";
import { type CartTab, CartTabs } from "#/components/cart/cart-tabs";
import { CouponForm } from "#/components/cart/coupon-form";
import { SavedList } from "#/components/cart/saved-list";
import { Totals } from "#/components/cart/totals";
import { Price } from "#/components/money";
import { buttonClass } from "#/components/ui/button";
import { SectionBoundary } from "#/components/ui/error-boundary";
import { EmptyState, Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { cartBlockers, cartItemCount } from "#/lib/cart";
import type { Cart, CartLine as CartLineData } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/**
 * The cart. Lines with optimistic, debounced quantity steppers; live stock / price problems flagged
 * per line and summed up in a banner; discount codes; the API-computed summary (sticky on desktop,
 * a compact checkout bar on phones). Checkout stays locked while a line has an unresolved problem or
 * a change is still syncing, so the shopper can never check out a cart the API would reject. Every
 * change round-trips to the API and the returned cart replaces local state.
 */
export function CartView({
    initial,
    emptyExtra,
    initialTab = "cart",
}: {
    initial: Cart | null;
    emptyExtra?: ReactNode;
    initialTab?: CartTab;
}) {
    const t = useTranslations("cart");
    const locale = useLocale();
    const toast = useToast();
    const run = useActionRunner();
    const [cart, setCart] = useState<Cart | null>(initial);
    const [tab, setTab] = useState<CartTab>(initialTab);
    const [pendingLines, setPendingLines] = useState<Set<number>>(() => new Set());
    const Arrow = locale === "fa" ? ArrowLeft : ArrowRight;

    const onCart = useCallback((next: Cart) => setCart(next), []);
    const onPendingChange = useCallback((lineId: number, pending: boolean) => {
        setPendingLines((current) => {
            if (current.has(lineId) === pending) return current;
            const next = new Set(current);
            if (pending) next.add(lineId);
            else next.delete(lineId);
            return next;
        });
    }, []);
    const onRemoved = useCallback(
        (line: CartLineData) => {
            toast({
                tone: "info",
                title: t("removed", { name: line.name ?? "" }),
                action: {
                    label: t("undo"),
                    onClick: () => {
                        void run(() =>
                            addToCart({
                                productId: line.product_id,
                                variationId: line.variation_id ?? null,
                                quantity: line.quantity,
                            }),
                        ).then((result) => {
                            if (result.ok) setCart(result.data);
                            else toast({ tone: "error", title: result.error });
                        });
                    },
                },
            });
        },
        [run, t, toast],
    );

    const onSaved = useCallback(
        (line: CartLineData) => {
            toast({
                tone: "success",
                title: t("savedForLater", { name: line.name ?? "" }),
                action: { label: t("viewNext"), onClick: () => setTab("next") },
            });
        },
        [t, toast],
    );

    const saved = cart?.saved_items ?? [];
    const tabs =
        saved.length > 0 || tab === "next" ? (
            <CartTabs active={tab} cartCount={cartItemCount(cart)} nextCount={saved.length} onChange={setTab} />
        ) : null;

    if (tab === "next") {
        return (
            <div className="space-y-5">
                {tabs}
                <div role="tabpanel" id="cart-panel-next" aria-labelledby="cart-tab-next">
                    <SectionBoundary>
                        <SavedList items={saved} onCart={onCart} onMoved={() => undefined} />
                    </SectionBoundary>
                </div>
            </div>
        );
    }

    if (!cart || cart.items.length === 0) {
        return (
            <div className="space-y-12">
                {tabs}
                <EmptyState
                    icon={<ShoppingBag aria-hidden="true" />}
                    title={t("empty")}
                    body={t("emptyBody")}
                    action={
                        <Link href={routes.products.generate()} className={buttonClass("primary", "lg")}>
                            {t("startShopping")}
                        </Link>
                    }
                />
                {emptyExtra}
            </div>
        );
    }

    const blockers = cartBlockers(cart.items);
    const syncing = pendingLines.size > 0;
    const selectedRate = cart.shipping_rates.find((r) => r.selected);
    const count = cartItemCount(cart);
    const canCheckout = blockers.length === 0 && !syncing;
    const discount = cart.totals.discount_total + cart.totals.discount_tax_total;

    const checkoutButton = (className: string) =>
        canCheckout ? (
            <Link href={routes.checkout.start.generate()} className={buttonClass("primary", "lg", className)}>
                <LockKeyhole aria-hidden="true" className="size-4.5" />
                {t("checkout")}
            </Link>
        ) : (
            <button
                type="button"
                disabled
                aria-describedby="checkout-blocked"
                className={buttonClass("primary", "lg", className)}
            >
                <LockKeyhole aria-hidden="true" className="size-4.5" />
                {t("checkout")}
            </button>
        );

    return (
        <div className="space-y-5">
            {tabs}
            {blockers.length > 0 ? (
                <Notice
                    tone="warning"
                    title={t("attentionTitle", { count: blockers.length, formatted: formatNumber(blockers.length, locale) })}
                >
                    {t("attentionBody")}
                </Notice>
            ) : null}
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-8">
                <section
                    aria-labelledby="cart-lines"
                    className="self-start rounded-xl border border-border bg-surface px-4 shadow-card sm:px-5"
                >
                    <h2 id="cart-lines" className="sr-only">
                        {t("title")}
                    </h2>
                    <SectionBoundary>
                        <ul className="divide-y divide-border">
                            {cart.items.map((line, index) => (
                                <CartLine
                                    key={line.id}
                                    line={line}
                                    priority={index === 0}
                                    onCart={onCart}
                                    onPendingChange={onPendingChange}
                                    onRemoved={onRemoved}
                                    onSaved={onSaved}
                                />
                            ))}
                        </ul>
                    </SectionBoundary>
                </section>

                <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
                    <SectionBoundary>
                        <div className="space-y-5 rounded-xl border border-border bg-surface p-5 shadow-card">
                            <div className="flex items-baseline justify-between gap-3">
                                <h2 className="text-lg font-extrabold text-foreground">{t("summary")}</h2>
                                <span className="text-sm text-muted-foreground">
                                    {t("itemCount", { count, formatted: formatNumber(count, locale) })}
                                </span>
                            </div>
                            <CouponForm cart={cart} onCart={onCart} />
                            <div className="border-t border-border pt-4">
                                <Totals
                                    totals={cart.totals}
                                    shippingKnown={Boolean(selectedRate)}
                                    showShipping={cart.totals.needs_shipping}
                                />
                            </div>
                            {discount > 0 ? (
                                <p className="rounded-md bg-success-soft px-3 py-2 text-center text-sm font-semibold text-success-ink">
                                    {t("youSave")} <Price value={discount} />
                                </p>
                            ) : null}
                            <div className="hidden space-y-2 lg:block">
                                {checkoutButton("w-full")}
                                {!canCheckout ? (
                                    <p id="checkout-blocked" className="text-center text-xs leading-5 text-muted-foreground">
                                        {syncing && blockers.length === 0 ? t("checkoutSyncing") : t("checkoutBlocked")}
                                    </p>
                                ) : null}
                            </div>
                            <ul className="space-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
                                <li className="flex items-center gap-2">
                                    <ShieldCheck aria-hidden="true" className="size-4 text-success-ink" />
                                    {t("trustSecure")}
                                </li>
                                {cart.totals.needs_shipping ? (
                                    <li className="flex items-center gap-2">
                                        <Truck aria-hidden="true" className="size-4 text-accent-ink" />
                                        {t("trustShipping")}
                                    </li>
                                ) : null}
                            </ul>
                        </div>
                    </SectionBoundary>
                    <Link
                        href={routes.products.generate()}
                        className="hidden items-center justify-center gap-1.5 text-sm font-semibold text-accent-ink hover:underline lg:flex"
                    >
                        {t("continue")}
                        <Arrow aria-hidden="true" className="size-4" />
                    </Link>
                </aside>
            </div>

            <div className="fixed inset-x-0 bottom-[calc(3.9rem+env(safe-area-inset-bottom))] z-20 border-t border-border bg-raised/95 px-4 py-3 shadow-bar backdrop-blur-xl md:bottom-0 lg:hidden">
                <div className="mx-auto flex max-w-3xl items-center gap-3">
                    <div className="min-w-0 leading-tight">
                        <span className="block text-2xs text-muted-foreground">{t("total")}</span>
                        <Price value={cart.totals.grand_total} split className="text-lg font-extrabold text-foreground" />
                    </div>
                    {checkoutButton("flex-1")}
                </div>
                {!canCheckout ? (
                    <p className="mx-auto mt-1.5 max-w-3xl text-center text-2xs text-muted-foreground">
                        {syncing && blockers.length === 0 ? t("checkoutSyncing") : t("checkoutBlocked")}
                    </p>
                ) : null}
            </div>
            <div aria-hidden="true" className="h-24 lg:hidden" />
            <span className="sr-only" aria-live="polite">
                {t("itemCount", { count, formatted: formatNumber(count, locale) })}
            </span>
        </div>
    );
}
