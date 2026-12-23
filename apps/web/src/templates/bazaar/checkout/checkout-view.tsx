"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useCallback, useEffect, useState } from "react";

import { emptyAddressDraft } from "#/lib/address";
import type { AddressOwner } from "#/lib/address";
import { keys } from "#/lib/client/keys";
import { useCart } from "#/lib/client/use-cart";
import { type CheckoutStep, useCheckoutController } from "#/lib/client/use-checkout";
import type { Cart, CustomerAddress, PaymentMethod, Region } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";

import { AddressEditor } from "../address/address-editor";
import { AddressPickerSheet } from "../address/address-picker";
import { Button, ButtonLink } from "../ui/button";
import { Container } from "../ui/layout";
import { Notice } from "../ui/notice";
import { useOverlay } from "../ui/overlay";
import { useToast } from "../ui/toast";

import { type CheckoutStepKey, CheckoutProgress } from "./checkout-progress";
import { CheckoutActionBar, CheckoutSummary } from "./checkout-summary";
import { DeliveryStep } from "./delivery-step";
import { CHECKOUT_COLUMNS, CHECKOUT_PAGE, CHECKOUT_STEPS } from "./frame";
import { PaymentStep } from "./payment-step";
import { PhoneVerificationSheet } from "./phone-verification";

/** The checkout props a server page hands over (all serializable). */
export interface CheckoutViewProps {
    initialCart: Cart;
    regions: Region[];
    methods: PaymentMethod[];
    addresses: CustomerAddress[];
    owner: AddressOwner | null;
    signedInAs: string | null;
    preferredAddressId: string | null;
    guestDestination: { regionId: number; cityId: number | null; cityName: string | null } | null;
    initialStep: CheckoutStepKey;
    /** A guest verifies their mobile when placing the order and the purchase signs them up / in. */
    guestAutoAccount: boolean;
    /** Dev / demo shops: where the mock SMS gateway shows the code. */
    devInboxUrl: string | null;
}

const SECTION_FOR: Record<CheckoutStep, string> = {
    address: "bazaar-address-step",
    email: "bazaar-address-step",
    shipping: "bazaar-shipping-step",
    slot: "bazaar-shipping-step",
    payment: "bazaar-payment-step",
};

/** Mirror the step in the URL (`?step=payment`) so the browser's back button returns to delivery. */
function pushStep(step: CheckoutStepKey) {
    try {
        const url = new URL(window.location.href);
        if (step === "payment") url.searchParams.set("step", "payment");
        else url.searchParams.delete("step");
        window.history.pushState(window.history.state, "", url);
    } catch {
        /** No history API: the step still changes, only the back button won't step back. */
    }
}

/**
 * The bazaar checkout: two client steps on one route, so the guest's typed address and the order's
 * idempotency key never cross a navigation. **Address & delivery** — the preselected saved address
 * (or the smart form), the shipment with its delivery methods and the day/window picker; **Payment
 * & review** — what ships where and when, payment methods, discount codes and a note, then place
 * order. All business rules live in the shared `useCheckoutController`; this file is layout. Every
 * cart the API returns is written to the shared cart cache (the header badge follows), and a coupon
 * applied here flows back into the controller.
 */
export function CheckoutView(props: CheckoutViewProps) {
    const t = useTranslations("checkout");
    const tb = useTranslations("bazaar.checkout");
    const locale = useLocale();
    const toast = useToast();
    const client = useQueryClient();
    const { cart: cached } = useCart();
    const [step, setStep] = useState<CheckoutStepKey>(props.initialStep);
    const [pickerOpen, setPickerOpen] = useState(false);
    /** The "add an address" editor: no payload beyond "open", but each opening starts a fresh draft. */
    const editor = useOverlay<"new">();
    /** The guest's mobile verification, opened by "place order" (its state lives in the controller). */
    const verifySheet = useOverlay<"verify">();

    const scrollToSection = useCallback((id: string) => {
        requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }, []);

    const checkout = useCheckoutController({
        initialCart: props.initialCart,
        methods: props.methods,
        addresses: props.addresses,
        owner: props.owner,
        signedIn: props.signedInAs !== null,
        preferredAddressId: props.preferredAddressId,
        guestDestination: props.guestDestination,
        addressIdPrefix: "bazaar-checkout-address",
        notify: ({ tone, title }) => toast({ tone, title }),
        onInvalid: (invalid) => {
            if (invalid !== "payment") setStep("delivery");
            scrollToSection(SECTION_FOR[invalid]);
        },
        onCart: (next) => client.setQueryData(keys.cart(), next),
        guestAutoAccount: props.guestAutoAccount,
        onVerificationOpenChange: (open) => (open ? verifySheet.open("verify") : verifySheet.close()),
    });
    const { adoptCart, cart } = checkout;

    /** A cart changed through the shared cache (a coupon on the payment step) becomes the controller's. */
    useEffect(() => {
        if (cached && cached !== cart && cached.items.length > 0) adoptCart(cached);
    }, [cached, cart, adoptCart]);

    /** The browser's back / forward buttons move between the two steps. */
    useEffect(() => {
        const onPop = () =>
            setStep(new URL(window.location.href).searchParams.get("step") === "payment" ? "payment" : "delivery");
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    }, []);

    /** Opening on `?step=payment` with delivery incomplete (a reload mid-way) falls back to delivery. */
    useEffect(() => {
        if (props.initialStep === "payment" && !(checkout.addressDone && checkout.shippingDone) && !checkout.ratesPending) {
            // oxlint-disable-next-line react/set-state-in-effect -- the fallback depends on rates the controller loads after mount
            setStep("delivery");
        }
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- a one-time check once the preselected destination has settled
    }, [checkout.ratesPending]);

    const goToPayment = (event?: FormEvent) => {
        event?.preventDefault();
        if (!checkout.validate("delivery")) return;
        pushStep("payment");
        setStep("payment");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const goToDelivery = () => {
        pushStep("delivery");
        setStep("delivery");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const busy = checkout.placing || checkout.redirectingTo !== null;
    const itemCount = cart.items.reduce((sum, line) => sum + line.quantity, 0);

    return (
        <Container className={CHECKOUT_PAGE}>
            <h1 className="sr-only">{t("title")}</h1>
            <CheckoutProgress step={step} onDelivery={goToDelivery} />
            {checkout.blockers.length > 0 ? (
                <Notice
                    tone="warning"
                    title={t("cartNeedsAttention")}
                    className="mb-4"
                    action={
                        checkout.pricesOnlyChanged ? (
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={checkout.acceptNewPrices}
                                loading={checkout.acceptingPrices}
                            >
                                {t("confirmNewTotal")}
                            </Button>
                        ) : (
                            <ButtonLink href={routes.cart.generate()} size="sm" variant="outline">
                                {t("reviewCart")}
                            </ButtonLink>
                        )
                    }
                >
                    {t("cartNeedsAttentionBody")}
                </Notice>
            ) : null}
            <div className={CHECKOUT_COLUMNS}>
                <fieldset disabled={busy} className={cn(CHECKOUT_STEPS, busy && "opacity-70")}>
                    <legend className="sr-only">
                        {step === "delivery" ? tb("stepDelivery") : tb("stepPayment")}
                        {` · ${tb("itemCount", { count: itemCount, formatted: formatNumber(itemCount, locale) })}`}
                    </legend>
                    {step === "delivery" ? (
                        <DeliveryStep
                            checkout={checkout}
                            regions={props.regions}
                            owner={props.owner}
                            signedInAs={props.signedInAs}
                            onChangeAddress={() => setPickerOpen(true)}
                            onAddAddress={() => editor.open("new")}
                            onSubmit={goToPayment}
                        />
                    ) : (
                        <PaymentStep
                            checkout={checkout}
                            regions={props.regions}
                            signedIn={props.signedInAs !== null}
                            onEditDelivery={goToDelivery}
                        />
                    )}
                </fieldset>
                <CheckoutSummary checkout={checkout} step={step} onContinue={() => goToPayment()} />
            </div>
            <CheckoutActionBar checkout={checkout} step={step} onContinue={() => goToPayment()} />

            <AddressPickerSheet
                open={pickerOpen}
                onOpenChange={setPickerOpen}
                title={t("chooseAddress")}
                addresses={checkout.addresses}
                regions={props.regions}
                selectedId={checkout.selected ? String(checkout.selected.id) : null}
                onSelect={(address) => {
                    setPickerOpen(false);
                    checkout.chooseAddress(address);
                }}
                onAddNew={() => {
                    setPickerOpen(false);
                    editor.open("new");
                }}
            />
            {verifySheet.payload !== null ? (
                <PhoneVerificationSheet
                    overlay={{ ...verifySheet.props, session: verifySheet.session }}
                    verification={checkout.verification}
                    devInboxUrl={props.devInboxUrl}
                />
            ) : null}
            {editor.payload ? (
                <AddressEditor
                    key={editor.session}
                    {...editor.props}
                    addressId={null}
                    initial={emptyAddressDraft(props.owner ?? undefined)}
                    regions={props.regions}
                    owner={props.owner}
                    onSaved={checkout.onAddressSaved}
                    showDefault={false}
                />
            ) : null}
        </Container>
    );
}
