"use client";

import { ExternalLink, LockKeyhole, RotateCcw, ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { useMoney } from "#/components/money";
import { cartItemCount } from "#/lib/cart";
import { CART_FIX_CODES, type CheckoutController, type CheckoutProblem, problemTone } from "#/lib/client/use-checkout";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { SummaryRows } from "../cart/summary-rows";
import { Amount } from "../ui/amount";
import { Button, ButtonLink } from "../ui/button";
import { StickyActionBar } from "../ui/layout";
import { Notice } from "../ui/notice";
import { Spinner } from "../ui/spinner";

import type { CheckoutStepKey } from "./checkout-progress";

/** The primary action's label and handler for the current step (`compact`: no amount — the bar shows the total beside it). */
function usePrimaryAction(checkout: CheckoutController, step: CheckoutStepKey, onContinue: () => void, compact = false) {
    const t = useTranslations("checkout");
    const tb = useTranslations("bazaar.checkout");
    const { format } = useMoney();
    if (step === "delivery") {
        return {
            label: tb("continueToPayment"),
            onClick: onContinue,
            disabled: checkout.blockers.length > 0 || checkout.ratesPending,
        };
    }
    let label = t("placeOrder");
    if (checkout.redirectingTo) label = t("redirecting");
    else if (checkout.placing) label = t("placing");
    else if (checkout.method?.kind === "redirect") {
        label = compact ? tb("payOnline") : t("pay", { amount: format(checkout.cart.totals.grand_total) });
    }
    return { label, onClick: () => checkout.submit(), disabled: !checkout.canPlace };
}

/** What the shopper can do about a refusal from "place order" (the same mapping in every template). */
function ProblemActions({
    problem,
    onRetry,
    onAcceptPrices,
    acceptingPrices,
}: {
    problem: CheckoutProblem;
    onRetry: () => void;
    onAcceptPrices: () => void;
    acceptingPrices: boolean;
}) {
    const t = useTranslations("checkout");
    const tc = useTranslations("common");
    if (problem.code === "E_UNAUTHORIZED") {
        return (
            <ButtonLink
                href={routes.login.generate(undefined, { next: routes.checkout.start.generate() })}
                size="sm"
                variant="outline"
            >
                {t("signInAgain")}
            </ButtonLink>
        );
    }
    if (problem.code && CART_FIX_CODES.has(problem.code)) {
        return (
            <ButtonLink href={routes.cart.generate()} size="sm" variant="outline">
                {t("reviewCart")}
            </ButtonLink>
        );
    }
    if (problem.code === "E_PRICE_CHANGED") {
        return (
            <Button size="sm" variant="outline" onClick={onAcceptPrices} loading={acceptingPrices}>
                {t("confirmNewTotal")}
            </Button>
        );
    }
    if (problem.retryable) {
        return (
            <Button size="sm" variant="outline" onClick={onRetry} iconStart={<RotateCcw aria-hidden="true" className="size-4" />}>
                {tc("retry")}
            </Button>
        );
    }
    return null;
}

/** The refusal notice and the "opening the gateway" state, shown above every primary button. */
function PlacingState({ checkout }: { checkout: CheckoutController }) {
    const t = useTranslations("checkout");
    const nodes: ReactNode[] = [];
    if (checkout.problem) {
        nodes.push(
            <Notice
                key="problem"
                live
                tone={problemTone(checkout.problem.code)}
                action={
                    <ProblemActions
                        problem={checkout.problem}
                        onRetry={() => checkout.submit()}
                        onAcceptPrices={checkout.acceptNewPrices}
                        acceptingPrices={checkout.acceptingPrices}
                    />
                }
            >
                {checkout.problem.message}
                {checkout.problem.products?.length ? (
                    <ul
                        aria-label={t("sampleItems")}
                        data-testid="refused-products"
                        className="mt-1 max-h-24 list-disc space-y-0.5 overflow-y-auto ps-4 font-bold text-foreground"
                    >
                        {checkout.problem.products.map((product) => (
                            <li key={product.id}>
                                <bdi>{product.name}</bdi>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </Notice>,
        );
    }
    if (checkout.redirectingTo) {
        nodes.push(
            <output key="redirect" className="block space-y-2 rounded-card bg-accent-soft p-3 text-body-sm text-foreground">
                <span className="flex items-center gap-2 font-bold">
                    <Spinner className="size-4 text-accent-ink" />
                    {t("redirectingBody")}
                </span>
                {checkout.showManualLink ? (
                    <a
                        href={checkout.redirectingTo}
                        className="inline-flex items-center gap-1.5 font-bold text-accent-ink hover:underline"
                    >
                        {t("openGateway")}
                        <ExternalLink aria-hidden="true" className="size-4" />
                    </a>
                ) : null}
            </output>,
        );
    }
    return nodes.length > 0 ? <div className="space-y-2">{nodes}</div> : null;
}

/**
 * The desktop order summary (sticky end column): item count with a link back to the cart, the API's
 * totals (shipping becomes an amount once a method is chosen), refusals with their fix, and the
 * step's primary action — "continue to payment" or "place order" / "pay …". On phones it renders
 * inline (totals only); the sticky bar carries the action.
 */
export function CheckoutSummary({
    checkout,
    step,
    onContinue,
}: {
    checkout: CheckoutController;
    step: CheckoutStepKey;
    onContinue: () => void;
}) {
    const t = useTranslations("checkout");
    const tc = useTranslations("common");
    const tb = useTranslations("bazaar.checkout");
    const locale = useLocale();
    const action = usePrimaryAction(checkout, step, onContinue);
    const count = cartItemCount(checkout.cart);
    return (
        <aside aria-label={t("yourOrder")} className="space-y-3 lg:sticky lg:top-20">
            <div className="space-y-4 lg:rounded-tile lg:border lg:border-divider lg:p-5">
                <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-title-sm font-bold text-foreground">{t("yourOrder")}</h2>
                    <ShopLink href={routes.cart.generate()} className="text-body-sm font-bold text-accent-ink hover:underline">
                        {tc("edit")}
                        <span className="sr-only"> ({tb("itemCount", { count, formatted: formatNumber(count, locale) })})</span>
                    </ShopLink>
                </div>
                <SummaryRows
                    cart={checkout.cart}
                    shippingKnown={checkout.selectedRate !== null}
                    shippingNote={tb("shippingPending")}
                />
                <div className="hidden space-y-3 lg:block">
                    <PlacingState checkout={checkout} />
                    {checkout.redirectingTo ? null : (
                        <Button
                            block
                            size="lg"
                            onClick={action.onClick}
                            disabled={action.disabled}
                            loading={checkout.placing}
                            iconStart={step === "payment" ? <LockKeyhole aria-hidden="true" className="size-4.5" /> : undefined}
                        >
                            {action.label}
                        </Button>
                    )}
                </div>
                <p className="flex items-start gap-2 text-caption leading-5 text-muted-foreground">
                    <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-ink" />
                    {t("terms")}
                </p>
            </div>
        </aside>
    );
}

/** The phone's sticky checkout bar: the step's primary action and the payable total (refusals above it). */
export function CheckoutActionBar({
    checkout,
    step,
    onContinue,
}: {
    checkout: CheckoutController;
    step: CheckoutStepKey;
    onContinue: () => void;
}) {
    const tb = useTranslations("bazaar.checkout");
    const action = usePrimaryAction(checkout, step, onContinue, true);
    const above = checkout.problem || checkout.redirectingTo ? <PlacingState checkout={checkout} /> : undefined;
    return (
        <StickyActionBar above={above}>
            <Button
                size="lg"
                className="flex-1"
                onClick={action.onClick}
                disabled={action.disabled || checkout.redirectingTo !== null}
                loading={checkout.placing || checkout.redirectingTo !== null}
            >
                {action.label}
            </Button>
            <div className="flex shrink-0 flex-col items-end leading-tight">
                <span className="text-caption text-muted-foreground">{tb("payable")}</span>
                <Amount value={checkout.cart.totals.grand_total} size="lg" className="text-foreground" />
            </div>
        </StickyActionBar>
    );
}
