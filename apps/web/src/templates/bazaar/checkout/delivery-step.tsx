"use client";

import { CalendarClock, LogIn, MapPin, RotateCcw, Truck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState } from "react";

import type { AddressOwner } from "#/lib/address";
import type { CheckoutController } from "#/lib/client/use-checkout";
import type { Region } from "#/lib/data";
import type { SlotDay } from "#/lib/delivery-slots";
import { formatNumber, localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { AddressCard } from "../address/address-card";
import { AddressFields } from "../address/address-fields";
import { RATES_HINT, rememberCount } from "../cart/count-hint";
import { ProductImage } from "../product/product-image";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/controls";
import { Skeleton } from "../ui/feedback";
import { Field, Input } from "../ui/field";
import { ChevronForward } from "../ui/layout";
import { Notice } from "../ui/notice";
import { Spinner } from "../ui/spinner";
import { FOCUS_RING } from "../ui/styles";

import {
    CHOSEN_ADDRESS,
    CHOSEN_ADDRESS_TITLE,
    ITEM_COUNT,
    ITEM_THUMB,
    ITEM_THUMBS,
    NEW_ADDRESS,
    RATES_NOTE,
    RATES_TITLE,
    SECTION_LINK,
    SIGN_IN_LINK,
    SIGN_IN_ROW,
    SIGNED_IN_AS,
} from "./frame";
import { RatesSkeleton } from "./rates-skeleton";
import { CheckoutSection } from "./section";
import { ShippingOptions } from "./shipping-options";
import { SlotPicker } from "./slot-picker";

/**
 * Step 1, "Address & delivery": the destination (the preselected saved address in an accent card
 * with "change", or the smart address form for guests and shoppers without addresses), then the
 * shipment — its items as thumbnails, the delivery methods for that province as cards (carrier logo,
 * title, price, delivery estimate) and, only when the chosen method is a scheduled courier, the
 * day/window picker. Enter in the form continues to payment.
 */
export function DeliveryStep({
    checkout,
    regions,
    owner,
    signedInAs,
    onChangeAddress,
    onAddAddress,
    onSubmit,
}: {
    checkout: CheckoutController;
    regions: Region[];
    owner: AddressOwner | null;
    signedInAs: string | null;
    onChangeAddress: () => void;
    onAddAddress: () => void;
    onSubmit: (event?: FormEvent) => void;
}) {
    const t = useTranslations("checkout");
    const tb = useTranslations("bazaar.checkout");
    const tc = useTranslations("common");
    const tv = useTranslations("checkout.verify");
    const locale = useLocale();
    const signedIn = signedInAs !== null;
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;
    const { selected, usingSaved } = checkout;

    return (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
            {!signedIn ? (
                <div className={SIGN_IN_ROW}>
                    <LogIn aria-hidden="true" className="size-5 shrink-0 text-accent-ink" />
                    <p className="min-w-0 flex-1 text-body-sm text-foreground">
                        {checkout.verifiesPhone ? tv("guestPrompt") : tb("guestPrompt")}
                    </p>
                    <ShopLink
                        href={routes.login.generate(undefined, { next: routes.checkout.start.generate() })}
                        className={cn(SIGN_IN_LINK, "hover:underline", FOCUS_RING)}
                    >
                        {t("signInToTrack")}
                    </ShopLink>
                </div>
            ) : null}

            <CheckoutSection
                id="bazaar-address-step"
                title={t("address")}
                icon={MapPin}
                aside={
                    usingSaved ? (
                        <button
                            type="button"
                            onClick={onChangeAddress}
                            data-testid="change-address"
                            className={cn(SECTION_LINK, "hover:underline", FOCUS_RING)}
                        >
                            {t("changeAddress")}
                            <ChevronForward className="size-3.5" />
                        </button>
                    ) : null
                }
            >
                {usingSaved && selected ? (
                    <div data-testid="selected-address" className={CHOSEN_ADDRESS}>
                        <p className={CHOSEN_ADDRESS_TITLE}>{t("shipToSelected")}</p>
                        <AddressCard address={selected} provinceName={provinceName(selected.region_id)} />
                    </div>
                ) : (
                    <div className="space-y-4">
                        {signedIn && checkout.addresses.length > 0 ? (
                            <Button type="button" variant="outline" size="sm" onClick={onChangeAddress}>
                                {t("savedAddresses")}
                            </Button>
                        ) : null}
                        <AddressFields
                            idPrefix="bazaar-checkout-address"
                            value={checkout.draft}
                            onChange={checkout.changeDraft}
                            errors={checkout.draftErrors}
                            messages={checkout.draftMessages}
                            onBlurField={checkout.blurDraft}
                            regions={regions}
                            owner={signedIn ? owner : null}
                        />
                        {!signedIn ? (
                            <Field
                                label={t("email")}
                                htmlFor="bazaar-checkout-email"
                                optional={tc("optional")}
                                error={checkout.stepError.email}
                                hint={t("emailHint")}
                            >
                                <Input
                                    id="bazaar-checkout-email"
                                    type="email"
                                    inputMode="email"
                                    autoComplete="email"
                                    dir="ltr"
                                    className="text-start"
                                    invalid={Boolean(checkout.stepError.email)}
                                    value={checkout.email}
                                    onChange={(event) => checkout.setEmail(event.target.value)}
                                />
                            </Field>
                        ) : (
                            <Checkbox
                                label={t("saveAddress")}
                                checked={checkout.saveToBook}
                                onCheckedChange={checkout.setSaveToBook}
                            />
                        )}
                    </div>
                )}
                {checkout.stepError.address ? (
                    <p role="alert" className="mt-3 text-body-sm text-danger-ink">
                        {checkout.stepError.address}
                    </p>
                ) : null}
                {signedInAs ? <p className={SIGNED_IN_AS}>{t("signedInAs", { who: localDigits(signedInAs, locale) })}</p> : null}
                {signedIn && usingSaved ? (
                    <button type="button" onClick={onAddAddress} className={cn(NEW_ADDRESS, "hover:underline", FOCUS_RING)}>
                        + {tb("newAddress")}
                    </button>
                ) : null}
            </CheckoutSection>

            {checkout.needsShipping ? <ShipmentSection checkout={checkout} /> : null}

            <button type="submit" className="sr-only" tabIndex={-1}>
                {tb("continueToPayment")}
            </button>
        </form>
    );
}

/** The shipment: thumbnails of what ships, the delivery methods, and the time-slot picker when required. */
function ShipmentSection({ checkout }: { checkout: CheckoutController }) {
    const t = useTranslations("checkout");
    const td = useTranslations("delivery");
    const tb = useTranslations("bazaar.checkout");
    const tc = useTranslations("common");
    const locale = useLocale();
    const { cart, selectedRate, ratesPending, slotPending } = checkout;
    const count = cart.items.reduce((sum, line) => sum + line.quantity, 0);
    /**
     * Whether the rates were ever asked for. The controller asks right after the first render, so until
     * then an empty list means "not known yet", not "nothing ships here".
     */
    const [asked, setAsked] = useState(false);
    if (ratesPending && !asked) setAsked(true);
    const rateCount = cart.shipping_rates.length;
    useEffect(() => {
        if (rateCount > 0) rememberCount(RATES_HINT, rateCount);
    }, [rateCount]);

    let rates;
    if (checkout.ratesError) {
        rates = (
            <Notice
                tone="danger"
                title={t("ratesFailed")}
                action={
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={checkout.retryRates}
                        loading={ratesPending}
                        iconStart={<RotateCcw aria-hidden="true" className="size-4" />}
                    >
                        {tc("retry")}
                    </Button>
                }
            >
                {checkout.ratesError}
            </Notice>
        );
    } else if (!checkout.destination.regionId) {
        rates = <p className={RATES_NOTE}>{t("shippingNeedsAddress")}</p>;
    } else if ((ratesPending || !asked) && cart.shipping_rates.length === 0) {
        rates = <RatesSkeleton />;
    } else if (cart.shipping_rates.length === 0) {
        rates = (
            <Notice tone="warning" title={t("noShipping")}>
                {t("noShippingBody")}
            </Notice>
        );
    } else {
        rates = (
            <div aria-busy={ratesPending || undefined}>
                <ShippingOptions
                    label={t("shipping")}
                    options={cart.shipping_rates}
                    selectedId={selectedRate?.id ?? null}
                    onSelect={checkout.pickRate}
                    disabled={ratesPending}
                />
            </div>
        );
    }

    return (
        <CheckoutSection
            id="bazaar-shipping-step"
            title={tb("shipment")}
            icon={Truck}
            aside={
                <span className="flex items-center gap-2">
                    {ratesPending || slotPending ? <Spinner className="size-4 text-muted-foreground" /> : null}
                    <span className={ITEM_COUNT}>{tb("itemCount", { count, formatted: formatNumber(count, locale) })}</span>
                </span>
            }
        >
            <ul data-drag-scroll="" className={ITEM_THUMBS} aria-label={tb("orderItems")}>
                {cart.items.map((line, index) => (
                    <li key={line.id} className={ITEM_THUMB}>
                        <span className="absolute inset-0 overflow-hidden rounded-card">
                            <ProductImage src={line.image} alt={line.name ?? ""} sizes="72px" priority={index < 4} />
                        </span>
                        {line.quantity > 1 ? (
                            <span className="absolute -end-1 -bottom-1 grid h-5 min-w-5 place-items-center rounded-pill bg-foreground px-1 text-caption font-bold text-surface tabular-nums">
                                {formatNumber(line.quantity, locale)}
                            </span>
                        ) : null}
                    </li>
                ))}
            </ul>

            <h3 className={RATES_TITLE}>{t("shipping")}</h3>
            {rates}
            {checkout.stepError.shipping ? (
                <p role="alert" className="mt-2 text-body-sm text-danger-ink">
                    {checkout.stepError.shipping}
                </p>
            ) : null}

            {selectedRate && checkout.slotRequired ? (
                <div className="mt-5 space-y-3 border-t border-divider pt-5">
                    <h3 className="flex items-center gap-2 text-body font-bold text-foreground">
                        <CalendarClock aria-hidden="true" className="size-4.5 text-muted-foreground" />
                        {td("title")}
                    </h3>
                    {checkout.slotsError ? (
                        <Notice
                            tone="danger"
                            action={
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={checkout.loadSlots}
                                    loading={slotPending}
                                    iconStart={<RotateCcw aria-hidden="true" className="size-4" />}
                                >
                                    {tc("retry")}
                                </Button>
                            }
                        >
                            {checkout.slotsError}
                        </Notice>
                    ) : checkout.liveCalendar === null ? (
                        <div className="flex gap-2 overflow-hidden" aria-busy="true">
                            {[0, 1, 2, 3, 4, 5].map((i) => (
                                <Skeleton key={i} className="h-25 w-23 shrink-0 rounded-tile" />
                            ))}
                        </div>
                    ) : (
                        <SlotPicker
                            key={checkout.liveCalendar.shipping_zone_method_id ?? "none"}
                            days={checkout.liveCalendar.days as SlotDay[]}
                            baseCost={selectedRate.total}
                            selected={checkout.slotSelected}
                            onSelect={checkout.pickSlot}
                            disabled={slotPending}
                            error={checkout.stepError.slot ?? null}
                        />
                    )}
                </div>
            ) : null}
        </CheckoutSection>
    );
}
