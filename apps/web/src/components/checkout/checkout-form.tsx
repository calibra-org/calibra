"use client";

import { cn } from "@raayti/shared";
import {
    CalendarClock,
    Check,
    CreditCard,
    ExternalLink,
    Landmark,
    LockKeyhole,
    MapPin,
    RotateCcw,
    ShieldCheck,
    Truck,
    UserRound,
    Wallet,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { AddressCard } from "#/components/address/address-card";
import { AddressEditor } from "#/components/address/address-editor";
import { AddressFields } from "#/components/address/address-fields";
import { AddressPicker } from "#/components/address/address-picker";
import { OtpForm } from "#/components/auth/otp-form";
import { Totals } from "#/components/cart/totals";
import { DeliverySlotPicker } from "#/components/checkout/delivery-slot-picker";
import { PhoneVerification } from "#/components/checkout/phone-verification";
import { ShippingRateContent } from "#/components/checkout/shipping-rate";
import { Price, useMoney } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Button, buttonClass, Spinner } from "#/components/ui/button";
import { SectionBoundary } from "#/components/ui/error-boundary";
import { Checkbox, Field, Input, RadioCard, Textarea } from "#/components/ui/field";
import { Badge, Notice } from "#/components/ui/misc";
import { Sheet } from "#/components/ui/sheet";
import { useToast } from "#/components/ui/toast";
import { emptyAddressDraft } from "#/lib/address";
import { CART_FIX_CODES, problemTone, useCheckoutController } from "#/lib/client/use-checkout";
import type { Cart, CustomerAddress, PaymentMethod, Region } from "#/lib/data";
import type { SlotDay } from "#/lib/delivery-slots";
import { formatNumber, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

type Owner = { firstName: string; lastName: string; phone: string };

function Section({
    step,
    title,
    icon,
    done,
    children,
    aside,
    id,
}: {
    step: number;
    title: string;
    icon: ReactNode;
    done: boolean;
    children: ReactNode;
    aside?: ReactNode;
    id?: string;
}) {
    const locale = useLocale();
    return (
        <section
            id={id}
            aria-labelledby={`step-${step}`}
            className="rounded-xl border border-border bg-surface p-5 shadow-card sm:p-6"
        >
            <div className="mb-5 flex items-center justify-between gap-3">
                <h2 id={`step-${step}`} className="flex items-center gap-3 text-base font-bold text-foreground sm:text-lg">
                    <span
                        className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold transition-colors",
                            done ? "bg-success text-accent-foreground" : "bg-muted text-muted-foreground",
                        )}
                        aria-hidden="true"
                    >
                        {done ? <Check strokeWidth={3} className="size-4" /> : formatNumber(step, locale)}
                    </span>
                    <span className="flex items-center gap-2">
                        {title}
                        <span className="text-muted-foreground [&>svg]:size-4">{icon}</span>
                    </span>
                </h2>
                {aside}
            </div>
            {children}
        </section>
    );
}
/**
 * One-page checkout that never makes a returning shopper retype an address.
 *
 * - **Signed in with saved addresses**: the deliver-to choice (or the last-used / default address)
 *   is preselected and shown as a compact card; "change address" opens a sheet listing the saved
 *   addresses with "+ add a new address" (saved to the book, then selected).
 * - **Signed in without addresses / guests**: the smart form (label, province → city, street,
 *   plaque, unit, postal code, recipient). A signed-in shopper's typed address is saved to the book
 *   unless they untick it. A guest who signs in with OTP mid-checkout keeps what they typed: it is
 *   stashed for the reload and saved to their new address book on return.
 * - **Delivery**: rates for the destination's province, then — when the chosen method books time
 *   slots — a Digikala-style day + window picker (required); its surcharge comes back in the API's
 *   totals.
 *
 * "Place order" sends one idempotency key per visit, so a double click or retry never creates two
 * orders; refusals are explained where they happen (a stale delivery slot reloads the calendar).
 */
export function CheckoutForm({
    initialCart,
    regions,
    methods,
    addresses: initialAddresses,
    owner,
    signedInAs,
    preferredAddressId,
    guestDestination,
    devInboxUrl,
    guestAutoAccount = false,
}: {
    initialCart: Cart;
    regions: Region[];
    methods: PaymentMethod[];
    addresses: CustomerAddress[];
    owner: Owner | null;
    signedInAs: string | null;
    preferredAddressId: string | null;
    guestDestination: { regionId: number; cityId: number | null; cityName: string | null } | null;
    devInboxUrl: string | null;
    /** A guest verifies their mobile when placing the order and the purchase signs them up / in. */
    guestAutoAccount?: boolean;
}) {
    const t = useTranslations("checkout");
    const td = useTranslations("delivery");
    const tc = useTranslations("common");
    const locale = useLocale();
    const toast = useToast();
    const { format } = useMoney();
    const signedIn = signedInAs !== null;
    const [pickerOpen, setPickerOpen] = useState(false);
    const [editor, setEditor] = useState<{ key: number; address: CustomerAddress | null } | null>(null);
    const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    const {
        addresses,
        selected,
        usingSaved,
        draft,
        draftErrors,
        draftMessages,
        changeDraft,
        blurDraft,
        chooseAddress: applyAddress,
        onAddressSaved: applySavedAddress,
        saveToBook,
        setSaveToBook,
        email,
        setEmail,
        addressDone,
        cart,
        destination,
        needsShipping,
        selectedRate,
        pickRate,
        ratesPending,
        ratesError,
        retryRates,
        slotRequired,
        slotSelected,
        liveCalendar,
        slotsError,
        slotPending,
        loadSlots,
        pickSlot,
        shippingDone,
        method,
        methodId,
        pickMethod,
        note,
        setNote,
        blockers,
        pricesOnlyChanged,
        stepError,
        problem,
        placing,
        redirectingTo,
        showManualLink,
        canPlace,
        submit: onSubmit,
        acceptNewPrices,
        acceptingPrices,
        verification,
        verifiesPhone,
    } = useCheckoutController({
        initialCart,
        methods,
        addresses: initialAddresses,
        owner,
        signedIn,
        preferredAddressId,
        guestDestination,
        addressIdPrefix: "checkout-address",
        guestAutoAccount,
        notify: ({ tone, title }) => toast({ tone, title }),
        onInvalid: (step) =>
            scrollTo(
                step === "slot" || step === "shipping" ? "shipping-step" : step === "payment" ? "payment-step" : "address-step",
            ),
    });
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;
    const chooseAddress = (address: CustomerAddress) => {
        setPickerOpen(false);
        applyAddress(address);
    };
    const onAddressSaved = (address: CustomerAddress) => {
        setPickerOpen(false);
        applySavedAddress(address);
    };

    const problemActions = (code: string | null, retryable: boolean): ReactNode => {
        if (code === "E_UNAUTHORIZED") {
            return (
                <Link
                    href={routes.login.generate(undefined, { next: routes.checkout.start.generate() })}
                    className={buttonClass("outline", "sm")}
                >
                    {t("signInAgain")}
                </Link>
            );
        }
        if (code && CART_FIX_CODES.has(code)) {
            return (
                <Link href={routes.cart.generate()} className={buttonClass("outline", "sm")}>
                    {t("reviewCart")}
                </Link>
            );
        }
        if (code === "E_PRICE_CHANGED") {
            return (
                <Button size="sm" variant="outline" onClick={acceptNewPrices} disabled={acceptingPrices}>
                    {t("confirmNewTotal")}
                </Button>
            );
        }
        if (retryable) {
            return (
                <Button size="sm" variant="outline" onClick={() => onSubmit()}>
                    <RotateCcw aria-hidden="true" className="size-4" />
                    {tc("retry")}
                </Button>
            );
        }
        return null;
    };

    let submitLabel = t("placeOrder");
    if (redirectingTo) submitLabel = t("redirecting");
    else if (placing) submitLabel = t("placing");
    else if (method?.kind === "redirect") submitLabel = t("pay", { amount: format(cart.totals.grand_total) });

    const rateBase = selectedRate?.total ?? 0;

    return (
        <div className="space-y-5">
            {blockers.length > 0 ? (
                <Notice
                    tone="warning"
                    title={t("cartNeedsAttention")}
                    action={
                        pricesOnlyChanged ? (
                            <Button size="sm" variant="outline" onClick={acceptNewPrices} disabled={acceptingPrices}>
                                {t("confirmNewTotal")}
                            </Button>
                        ) : (
                            <Link href={routes.cart.generate()} className={buttonClass("outline", "sm")}>
                                {t("reviewCart")}
                            </Link>
                        )
                    }
                >
                    {t("cartNeedsAttentionBody")}
                </Notice>
            ) : null}
            {!signedIn ? (
                <details className="group rounded-xl border border-border bg-surface p-5 shadow-card lg:max-w-[calc(100%-25rem)]">
                    <summary className="flex cursor-pointer list-none items-center gap-3 text-sm leading-6 text-foreground">
                        <UserRound aria-hidden="true" className="size-5 shrink-0 text-accent-ink" />
                        <span className="flex-1">
                            {verifiesPhone ? t("verify.guestPrompt") : t("guestPrompt")}{" "}
                            <span className="font-bold text-accent-ink">{t("signInToTrack")}</span>
                        </span>
                    </summary>
                    <div className="mt-4 max-w-md">
                        {/* Outside the checkout <form> on purpose: forms cannot nest. */}
                        <OtpForm next={routes.checkout.start.generate()} devInboxUrl={devInboxUrl} compact />
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">{t("guestKeepsAddress")}</p>
                </details>
            ) : null}
            <form onSubmit={onSubmit} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-8">
                <fieldset disabled={placing || Boolean(redirectingTo)} className="min-w-0 space-y-5">
                    <legend className="sr-only">{t("title")}</legend>
                    <Section
                        id="address-step"
                        step={1}
                        title={t("address")}
                        icon={<MapPin aria-hidden="true" />}
                        done={addressDone}
                        aside={
                            usingSaved ? (
                                <button
                                    type="button"
                                    onClick={() => setPickerOpen(true)}
                                    className="text-sm font-semibold text-accent-ink hover:underline"
                                    data-testid="change-address"
                                >
                                    {t("changeAddress")}
                                </button>
                            ) : null
                        }
                    >
                        {signedInAs ? (
                            <p className="mb-4 text-sm text-muted-foreground">
                                {t("signedInAs", { who: localDigits(signedInAs, locale) })}
                            </p>
                        ) : null}
                        {usingSaved && selected ? (
                            <div
                                className="rounded-lg border border-border-strong bg-muted/40 p-4"
                                data-testid="selected-address"
                            >
                                <p className="mb-2 text-xs font-semibold text-muted-foreground">{t("shipToSelected")}</p>
                                <AddressCard address={selected} provinceName={provinceName(selected.region_id)} compact />
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <AddressFields
                                    idPrefix="checkout-address"
                                    value={draft}
                                    onChange={changeDraft}
                                    errors={draftErrors}
                                    messages={draftMessages}
                                    onBlurField={blurDraft}
                                    regions={regions}
                                    owner={signedIn ? owner : null}
                                />
                                {!signedIn ? (
                                    <Field
                                        label={t("email")}
                                        htmlFor="checkout-email"
                                        optionalLabel={tc("optional")}
                                        error={stepError.email}
                                        hint={t("emailHint")}
                                    >
                                        <Input
                                            id="checkout-email"
                                            type="email"
                                            inputMode="email"
                                            autoComplete="email"
                                            dir="ltr"
                                            className="text-start"
                                            value={email}
                                            onChange={(event) => setEmail(event.target.value)}
                                        />
                                    </Field>
                                ) : (
                                    <Checkbox
                                        label={t("saveAddress")}
                                        checked={saveToBook}
                                        onChange={(event) => setSaveToBook(event.target.checked)}
                                    />
                                )}
                            </div>
                        )}
                        {stepError.address ? (
                            <p role="alert" className="mt-3 text-xs text-danger-ink">
                                {stepError.address}
                            </p>
                        ) : null}
                    </Section>

                    {needsShipping ? (
                        <Section
                            id="shipping-step"
                            step={2}
                            title={t("shipping")}
                            icon={<Truck aria-hidden="true" />}
                            done={shippingDone}
                            aside={ratesPending || slotPending ? <Spinner className="text-muted-foreground" /> : null}
                        >
                            <div tabIndex={-1} className="space-y-5 outline-none">
                                {ratesError ? (
                                    <Notice
                                        tone="danger"
                                        title={t("ratesFailed")}
                                        action={
                                            <Button size="sm" variant="outline" onClick={retryRates} loading={ratesPending}>
                                                <RotateCcw aria-hidden="true" className="size-4" />
                                                {tc("retry")}
                                            </Button>
                                        }
                                    >
                                        {ratesError}
                                    </Notice>
                                ) : !destination.regionId ? (
                                    <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
                                        {t("shippingNeedsAddress")}
                                    </p>
                                ) : ratesPending && cart.shipping_rates.length === 0 ? (
                                    <div className="space-y-2" aria-busy="true">
                                        <div className="h-16 animate-pulse rounded-lg bg-muted" />
                                        <div className="h-16 animate-pulse rounded-lg bg-muted" />
                                    </div>
                                ) : cart.shipping_rates.length === 0 ? (
                                    <Notice tone="warning" title={t("noShipping")}>
                                        {t("noShippingBody")}
                                    </Notice>
                                ) : (
                                    <fieldset className="grid gap-2.5" aria-busy={ratesPending || undefined}>
                                        <legend className="sr-only">{t("shipping")}</legend>
                                        {cart.shipping_rates.map((rate) => (
                                            <RadioCard
                                                key={rate.id}
                                                name="shippingRate"
                                                checked={rate.selected}
                                                disabled={ratesPending}
                                                onChange={() => pickRate(rate.id)}
                                            >
                                                <ShippingRateContent rate={rate} />
                                            </RadioCard>
                                        ))}
                                    </fieldset>
                                )}
                                {stepError.shipping ? (
                                    <p role="alert" className="text-xs text-danger-ink">
                                        {stepError.shipping}
                                    </p>
                                ) : null}

                                {selectedRate && slotRequired ? (
                                    <div className="space-y-3 border-t border-border pt-5">
                                        <h3 className="flex items-center gap-2 font-bold text-foreground">
                                            <CalendarClock aria-hidden="true" className="size-4.5 text-muted-foreground" />
                                            {td("title")}
                                        </h3>
                                        {slotsError ? (
                                            <Notice
                                                tone="danger"
                                                action={
                                                    <Button size="sm" variant="outline" onClick={loadSlots} loading={slotPending}>
                                                        <RotateCcw aria-hidden="true" className="size-4" />
                                                        {tc("retry")}
                                                    </Button>
                                                }
                                            >
                                                {slotsError}
                                            </Notice>
                                        ) : liveCalendar === null ? (
                                            <div className="flex gap-2" aria-busy="true">
                                                {[0, 1, 2, 3].map((i) => (
                                                    <div
                                                        key={i}
                                                        className="h-24 w-24 shrink-0 animate-pulse rounded-lg bg-muted"
                                                    />
                                                ))}
                                            </div>
                                        ) : (
                                            <DeliverySlotPicker
                                                key={liveCalendar.shipping_zone_method_id ?? "none"}
                                                days={liveCalendar.days as SlotDay[]}
                                                baseCost={rateBase}
                                                selected={slotSelected}
                                                onSelect={pickSlot}
                                                disabled={slotPending}
                                                error={stepError.slot ?? null}
                                            />
                                        )}
                                    </div>
                                ) : null}
                            </div>
                        </Section>
                    ) : null}

                    <Section
                        id="payment-step"
                        step={needsShipping ? 3 : 2}
                        title={t("payment")}
                        icon={<Wallet aria-hidden="true" />}
                        done={Boolean(method)}
                    >
                        <div tabIndex={-1} className="outline-none">
                            {methods.length === 0 ? (
                                <Notice tone="warning">{t("noPayment")}</Notice>
                            ) : (
                                <fieldset className="grid gap-2.5">
                                    <legend className="sr-only">{t("payment")}</legend>
                                    {methods.map((m) => {
                                        const Icon =
                                            m.kind === "redirect" ? CreditCard : m.code === "bank_transfer" ? Landmark : Wallet;
                                        const active = m.id === methodId;
                                        return (
                                            <RadioCard
                                                key={m.id}
                                                name="paymentMethod"
                                                value={m.id}
                                                checked={active}
                                                onChange={() => pickMethod(m.id)}
                                            >
                                                <span className="flex items-center gap-2.5">
                                                    <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                                                    <span className="flex-1 font-semibold text-foreground">{m.name}</span>
                                                    {m.test_mode ? <Badge tone="warning">{t("testMode")}</Badge> : null}
                                                </span>
                                                {active && m.kind === "redirect" ? (
                                                    <span className="mt-1.5 block text-xs leading-5 text-muted-foreground">
                                                        {t("redirectNote")}
                                                    </span>
                                                ) : null}
                                                {active &&
                                                m.instructions &&
                                                (m.instructions.iban || m.instructions.account_name) ? (
                                                    <dl className="mt-3 grid cursor-text select-text gap-1.5 rounded-md bg-muted p-3 text-xs">
                                                        {m.instructions.iban ? (
                                                            <div className="flex justify-between gap-3">
                                                                <dt className="text-muted-foreground">
                                                                    <bdi>{t("iban")}</bdi>
                                                                </dt>
                                                                <dd dir="ltr" className="font-mono text-foreground">
                                                                    {m.instructions.iban}
                                                                </dd>
                                                            </div>
                                                        ) : null}
                                                        {m.instructions.account_name ? (
                                                            <div className="flex justify-between gap-3">
                                                                <dt className="text-muted-foreground">{t("accountName")}</dt>
                                                                <dd className="text-foreground">{m.instructions.account_name}</dd>
                                                            </div>
                                                        ) : null}
                                                        {m.instructions.bank_name ? (
                                                            <div className="flex justify-between gap-3">
                                                                <dt className="text-muted-foreground">{t("bankName")}</dt>
                                                                <dd className="text-foreground">{m.instructions.bank_name}</dd>
                                                            </div>
                                                        ) : null}
                                                        {m.instructions.notes ? (
                                                            <p className="pt-1 text-muted-foreground">{m.instructions.notes}</p>
                                                        ) : null}
                                                    </dl>
                                                ) : null}
                                            </RadioCard>
                                        );
                                    })}
                                </fieldset>
                            )}
                            {stepError.payment ? (
                                <p role="alert" className="mt-2 text-xs text-danger-ink">
                                    {stepError.payment}
                                </p>
                            ) : null}
                        </div>
                        <Field label={t("note")} htmlFor="note" optionalLabel={tc("optional")} className="mt-5">
                            <Textarea
                                id="note"
                                name="note"
                                maxLength={2000}
                                placeholder={t("notePlaceholder")}
                                value={note}
                                onChange={(event) => setNote(event.target.value)}
                            />
                        </Field>
                    </Section>
                </fieldset>

                <aside className="lg:sticky lg:top-24 lg:self-start">
                    <SectionBoundary>
                        <div className="space-y-5 rounded-xl border border-border bg-surface p-5 shadow-card">
                            <div className="flex items-baseline justify-between">
                                <h2 className="text-lg font-extrabold text-foreground">{t("yourOrder")}</h2>
                                <Link
                                    href={routes.cart.generate()}
                                    className="text-sm font-semibold text-accent-ink hover:underline"
                                >
                                    {tc("edit")}
                                </Link>
                            </div>
                            <ul className="max-h-72 space-y-3 overflow-y-auto">
                                {cart.items.map((line) => (
                                    <li key={line.id} className="flex items-center gap-3">
                                        <span className="relative size-14 shrink-0 rounded-lg bg-muted">
                                            <span className="absolute inset-0 overflow-hidden rounded-lg">
                                                <ProductImage src={line.image} alt={line.name ?? ""} sizes="56px" />
                                            </span>
                                            <span className="absolute -top-1.5 -end-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1 text-2xs font-bold text-background tabular-nums">
                                                {formatNumber(line.quantity, locale)}
                                            </span>
                                        </span>
                                        <span className="line-clamp-2 flex-1 text-sm text-foreground">{line.name}</span>
                                        <Price value={line.price} className="text-xs font-semibold text-muted-foreground" />
                                    </li>
                                ))}
                            </ul>
                            <div className="border-t border-border pt-4">
                                <Totals totals={cart.totals} shippingKnown={Boolean(selectedRate)} showShipping={needsShipping} />
                            </div>
                            {problem ? (
                                <Notice tone={problemTone(problem.code)} action={problemActions(problem.code, problem.retryable)}>
                                    {problem.message}
                                    {problem.products?.length ? (
                                        <ul
                                            aria-label={t("sampleItems")}
                                            data-testid="refused-products"
                                            className="mt-1 list-disc space-y-0.5 ps-4 font-semibold"
                                        >
                                            {problem.products.map((product) => (
                                                <li key={product.id}>
                                                    <bdi>{product.name}</bdi>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : null}
                                </Notice>
                            ) : null}
                            {redirectingTo ? (
                                <output className="block space-y-2 rounded-lg bg-accent-soft p-4 text-sm text-foreground">
                                    <p className="flex items-center gap-2 font-semibold">
                                        <Spinner className="text-accent-ink" />
                                        {t("redirectingBody")}
                                    </p>
                                    {showManualLink ? (
                                        <a
                                            href={redirectingTo}
                                            className="inline-flex items-center gap-1.5 font-bold text-accent-ink underline-offset-4 hover:underline"
                                        >
                                            {t("openGateway")}
                                            <ExternalLink aria-hidden="true" className="size-4" />
                                        </a>
                                    ) : null}
                                </output>
                            ) : (
                                <Button type="submit" size="lg" className="w-full" loading={placing} disabled={!canPlace}>
                                    {!placing ? <LockKeyhole aria-hidden="true" className="size-4.5" /> : null}
                                    {submitLabel}
                                </Button>
                            )}
                            {verifiesPhone ? (
                                <p data-testid="guest-account-note" className="text-xs leading-5 text-muted-foreground">
                                    {t("verify.guestNote")}
                                </p>
                            ) : null}
                            <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-ink" />
                                {t("terms")}
                            </p>
                        </div>
                    </SectionBoundary>
                </aside>
            </form>

            <PhoneVerification verification={verification} devInboxUrl={devInboxUrl} />
            <Sheet open={pickerOpen} onClose={() => setPickerOpen(false)} desktop="dialog" title={t("chooseAddress")}>
                <AddressPicker
                    name="checkout-saved-address"
                    addresses={addresses}
                    regions={regions}
                    selectedId={selected ? String(selected.id) : null}
                    onSelect={chooseAddress}
                    onAddNew={() => {
                        setPickerOpen(false);
                        setEditor({ key: Date.now(), address: null });
                    }}
                />
            </Sheet>
            {editor ? (
                <AddressEditor
                    key={editor.key}
                    open
                    onClose={() => setEditor(null)}
                    addressId={null}
                    initial={emptyAddressDraft(owner ?? undefined)}
                    regions={regions}
                    owner={owner}
                    onSaved={onAddressSaved}
                    showDefault={false}
                />
            ) : null}
        </div>
    );
}
