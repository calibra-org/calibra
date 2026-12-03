"use client";

import { LockKeyhole, ShieldCheck, ShoppingCart, Truck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";

import { cartBlockers, cartItemCount } from "#/lib/cart";
import { useCart } from "#/lib/client/use-cart";
import type { Cart, CartLine as CartLineData } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { ShellHide } from "../shell/shell-hide";
import { Amount } from "../ui/amount";
import { Button, ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { Container, StickyActionBar } from "../ui/layout";
import { Notice } from "../ui/notice";
import { Tabs } from "../ui/tabs";
import { useToast } from "../ui/toast";

import { CartLine } from "./cart-line";
import { CouponBox } from "./coupon-box";
import { SavedList } from "./saved-list";
import { SummaryRows } from "./summary-rows";

export type CartTab = "cart" | "next";

/** Keep `?tab=next` in the address bar without a navigation (a reload or a shared link lands on the same tab). */
function syncTabParam(tab: CartTab) {
    try {
        const url = new URL(window.location.href);
        if (tab === "next") url.searchParams.set("tab", "next");
        else url.searchParams.delete("tab");
        window.history.replaceState(window.history.state, "", url);
    } catch {
        /** No history API (very old browsers): the tab still switches, the URL just doesn't follow. */
    }
}

/**
 * The bazaar cart: "Cart" and "Buy later" tabs with counts; lines with optimistic steppers and
 * per-line problem notices; discount codes; the API's summary in a sticky card on desktop and a
 * fixed checkout bar on phones. Checkout stays locked while a line has an unresolved problem or a
 * change is still syncing, with the reason next to the button. Reads and writes the shared cart
 * cache, so the header badge follows every change. `rails` (server-rendered suggestions) sit under
 * the cart tab.
 */
export function CartView({ initial, initialTab, rails }: { initial: Cart | null; initialTab: CartTab; rails?: ReactNode }) {
    const t = useTranslations("cart");
    const tb = useTranslations("bazaar.cart");
    const locale = useLocale();
    const toast = useToast();
    const { cart: cached } = useCart();
    const cart = cached ?? initial;
    const [tab, setTab] = useState<CartTab>(initialTab);
    const [pendingLines, setPendingLines] = useState<ReadonlySet<number>>(() => new Set());

    const changeTab = useCallback((next: CartTab) => {
        setTab(next);
        syncTabParam(next);
    }, []);
    const onPendingChange = useCallback((lineId: number, pending: boolean) => {
        setPendingLines((current) => {
            if (current.has(lineId) === pending) return current;
            const next = new Set(current);
            if (pending) next.add(lineId);
            else next.delete(lineId);
            return next;
        });
    }, []);
    const onSaved = useCallback(
        (line: CartLineData) =>
            toast({
                tone: "success",
                title: t("savedForLater", { name: line.name ?? "" }),
                action: { label: t("viewNext"), onClick: () => changeTab("next") },
            }),
        [changeTab, t, toast],
    );

    const lines = cart?.items ?? [];
    const saved = cart?.saved_items ?? [];
    const count = cartItemCount(cart);
    const digits = (value: string) => formatNumber(Number(value), locale);

    const cartPanel =
        !cart || lines.length === 0 ? (
            <div className="pb-6">
                <EmptyState
                    icon={ShoppingCart}
                    title={t("empty")}
                    body={t("emptyBody")}
                    action={
                        <>
                            <ButtonLink href={routes.products.generate()}>{t("startShopping")}</ButtonLink>
                            {saved.length > 0 ? (
                                <Button variant="outline" onClick={() => changeTab("next")}>
                                    {tb("openNext", { formatted: formatNumber(saved.length, locale) })}
                                </Button>
                            ) : null}
                        </>
                    }
                />
            </div>
        ) : (
            <FilledCart cart={cart} pendingLines={pendingLines} onPendingChange={onPendingChange} onSaved={onSaved} />
        );

    return (
        <Container className="pt-2 pb-32 lg:pt-6 lg:pb-12">
            <h1 className="sr-only">{t("title")}</h1>
            <Tabs
                value={tab}
                onValueChange={(next) => changeTab(next === "next" ? "next" : "cart")}
                formatCount={digits}
                listClassName="-mx-4 px-2 lg:mx-0 lg:px-0"
                items={[
                    { value: "cart", label: t("tabCart"), count },
                    { value: "next", label: t("tabNext"), count: saved.length },
                ]}
                panels={{
                    cart: <div className="pt-4">{cartPanel}</div>,
                    next: (
                        <div className="pt-4 pb-6">
                            <SavedList items={saved} onMoved={() => undefined} />
                        </div>
                    ),
                }}
            />
            {tab === "cart" && rails ? <div className="mt-2 space-y-8 border-t border-divider pt-6 lg:mt-8">{rails}</div> : null}
            <span className="sr-only" aria-live="polite">
                {t("itemCount", { count, formatted: formatNumber(count, locale) })}
            </span>
        </Container>
    );
}

function FilledCart({
    cart,
    pendingLines,
    onPendingChange,
    onSaved,
}: {
    cart: Cart;
    pendingLines: ReadonlySet<number>;
    onPendingChange: (lineId: number, pending: boolean) => void;
    onSaved: (line: CartLineData) => void;
}) {
    const t = useTranslations("cart");
    const tb = useTranslations("bazaar.cart");
    const locale = useLocale();
    const blockers = cartBlockers(cart.items);
    const syncing = pendingLines.size > 0;
    const canCheckout = blockers.length === 0 && !syncing;
    const count = cartItemCount(cart);
    const blockedReason = syncing && blockers.length === 0 ? t("checkoutSyncing") : t("checkoutBlocked");
    const discount = cart.totals.discount_total + cart.totals.discount_tax_total;

    const checkoutButton = (className: string, describedBy: string) =>
        canCheckout ? (
            <ButtonLink
                href={routes.checkout.start.generate()}
                size="lg"
                className={className}
                iconStart={<LockKeyhole aria-hidden="true" className="size-4.5" />}
            >
                {t("checkout")}
            </ButtonLink>
        ) : (
            <Button
                size="lg"
                disabled
                aria-describedby={describedBy}
                className={className}
                loading={syncing && blockers.length === 0}
                iconStart={<LockKeyhole aria-hidden="true" className="size-4.5" />}
            >
                {t("checkout")}
            </Button>
        );

    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6">
            <ShellHide parts={["bottom-nav"]} />
            <section aria-labelledby="bazaar-cart-lines" className="min-w-0 lg:rounded-tile lg:border lg:border-divider lg:px-5">
                <div className="flex items-center justify-between gap-3 lg:pt-4">
                    <h2 id="bazaar-cart-lines" className="text-title-sm font-bold text-foreground">
                        {t("title")}
                    </h2>
                    <span className="text-body-sm text-muted-foreground">
                        {t("itemCount", { count, formatted: formatNumber(count, locale) })}
                    </span>
                </div>
                {blockers.length > 0 ? (
                    <Notice
                        tone="warning"
                        className="mt-3"
                        title={t("attentionTitle", { count: blockers.length, formatted: formatNumber(blockers.length, locale) })}
                    >
                        {t("attentionBody")}
                    </Notice>
                ) : null}
                <ul className="divide-y divide-divider">
                    {cart.items.map((line, index) => (
                        <CartLine
                            key={line.id}
                            line={line}
                            priority={index === 0}
                            onPendingChange={onPendingChange}
                            onSaved={onSaved}
                        />
                    ))}
                </ul>
            </section>

            <aside className="space-y-3 lg:sticky lg:top-[calc(var(--sticky-top)+1rem)]">
                <div className="band -mx-4 h-2 lg:hidden" aria-hidden="true" />
                <div className="space-y-4 lg:rounded-tile lg:border lg:border-divider lg:p-5">
                    <h2 className="text-title-sm font-bold text-foreground">{t("summary")}</h2>
                    <SummaryRows cart={cart} shippingKnown={false} />
                    {discount > 0 ? (
                        <p className="rounded-card bg-success-soft px-3 py-2 text-center text-body-sm font-bold text-success-ink">
                            {tb("youSave")} <Amount value={discount} size="sm" />
                        </p>
                    ) : null}
                    <div className="hidden space-y-2 lg:block">
                        {checkoutButton("w-full", "bazaar-checkout-blocked")}
                        {!canCheckout ? (
                            <p id="bazaar-checkout-blocked" className="text-center text-body-sm text-muted-foreground">
                                {blockedReason}
                            </p>
                        ) : null}
                    </div>
                    <p className="flex items-start gap-2 text-body-sm text-muted-foreground">
                        <Truck aria-hidden="true" className="mt-1 size-4 shrink-0 text-accent-ink" />
                        {tb("shippingNote")}
                    </p>
                </div>
                <div className="border-y border-divider px-4 py-1 lg:rounded-tile lg:border lg:px-5">
                    <CouponBox cart={cart} />
                </div>
                <p className="flex items-center justify-center gap-2 py-1 text-caption text-muted-foreground">
                    <ShieldCheck aria-hidden="true" className="size-4 text-success-ink" />
                    {t("trustSecure")}
                </p>
            </aside>

            <StickyActionBar
                above={
                    !canCheckout ? (
                        <p id="bazaar-checkout-blocked-bar" className="text-center text-muted-foreground">
                            {blockedReason}
                        </p>
                    ) : undefined
                }
            >
                {checkoutButton("flex-1", "bazaar-checkout-blocked-bar")}
                <div className="flex shrink-0 flex-col items-end leading-tight">
                    <span className="text-caption text-muted-foreground">{tb("payable")}</span>
                    <Amount value={cart.totals.grand_total} size="lg" className="text-foreground" />
                </div>
            </StickyActionBar>
        </div>
    );
}
