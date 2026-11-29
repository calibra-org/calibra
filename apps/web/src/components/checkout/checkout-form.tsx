"use client";

import { cn } from "@calibra/shared";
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
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState, useTransition } from "react";

import { saveAddress } from "#/actions/account";
import { loadDeliverySlots, reloadCart, selectDeliverySlot, selectShippingRate, setCartDestination } from "#/actions/cart";
import { placeOrder } from "#/actions/checkout";
import { chooseDeliverTo } from "#/actions/location";
import { AddressCard } from "#/components/address/address-card";
import { AddressEditor } from "#/components/address/address-editor";
import { AddressFields } from "#/components/address/address-fields";
import { AddressPicker } from "#/components/address/address-picker";
import { OtpForm } from "#/components/auth/otp-form";
import { Totals } from "#/components/cart/totals";
import { DeliverySlotPicker } from "#/components/checkout/delivery-slot-picker";
import { Price, useMoney } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Button, buttonClass, Spinner } from "#/components/ui/button";
import { SectionBoundary } from "#/components/ui/error-boundary";
import { Checkbox, Field, Input, RadioCard, Textarea } from "#/components/ui/field";
import { Badge, Notice } from "#/components/ui/misc";
import { Sheet } from "#/components/ui/sheet";
import { useToast } from "#/components/ui/toast";
import {
    ADDRESS_FIELD_ORDER,
    type AddressDraft,
    type AddressErrors,
    type AddressField,
    addressFieldFor,
    emptyAddressDraft,
    preselectAddress,
    validateAddressDraft,
    validateAddressField,
} from "#/lib/address";
import { cartBlockers } from "#/lib/cart";
import { isEmail, isSafeRedirect } from "#/lib/checkout-validation";
import type { Cart, CustomerAddress, DeliverySlotCalendar, PaymentMethod, Region } from "#/lib/data";
import type { SlotDay } from "#/lib/delivery-slots";
import { formatNumber, localDigits } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { asciiDigits } from "#/lib/phone";
import { useActionRunner } from "#/lib/use-action";

type Owner = { firstName: string; lastName: string; phone: string };

/** A guest's typed address survives the OTP sign-in reload here, then goes into their address book. */
const GUEST_DRAFT_KEY = "calibra:checkout-address";

function readStash(): AddressDraft | null {
    try {
        const raw = window.sessionStorage.getItem(GUEST_DRAFT_KEY);
        return raw ? (JSON.parse(raw) as AddressDraft) : null;
    } catch {
        return null;
    }
}

function writeStash(draft: AddressDraft | null): void {
    try {
        if (draft) window.sessionStorage.setItem(GUEST_DRAFT_KEY, JSON.stringify(draft));
        else window.sessionStorage.removeItem(GUEST_DRAFT_KEY);
    } catch {
        /** Storage blocked (private mode): the guest simply retypes after signing in. */
    }
}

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

function newKey(): string {
    return typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

type SubmitProblem = { message: string; code: string | null; retryable: boolean };
type StepError = "address" | "shipping" | "slot" | "payment" | "email";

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
}) {
    const t = useTranslations("checkout");
    const td = useTranslations("delivery");
    const ta = useTranslations("addresses");
    const tc = useTranslations("common");
    const locale = useLocale();
    const router = useRouter();
    const toast = useToast();
    const run = useActionRunner();
    const { format } = useMoney();
    const signedIn = signedInAs !== null;

    const [addresses, setAddresses] = useState<CustomerAddress[]>(initialAddresses);
    const [selected, setSelected] = useState<CustomerAddress | null>(() =>
        preselectAddress(initialAddresses, preferredAddressId),
    );
    const [draft, setDraft] = useState<AddressDraft>(() => {
        const base = emptyAddressDraft(owner ?? undefined);
        if (guestDestination) {
            return {
                ...base,
                regionId: guestDestination.regionId,
                cityId: guestDestination.cityId,
                city: guestDestination.cityName ?? "",
            };
        }
        return base;
    });
    const [draftErrors, setDraftErrors] = useState<AddressErrors>({});
    const [draftMessages, setDraftMessages] = useState<Partial<Record<AddressField, string>>>({});
    const [saveToBook, setSaveToBook] = useState(true);
    const [email, setEmail] = useState("");
    const [pickerOpen, setPickerOpen] = useState(false);
    const [editor, setEditor] = useState<{ key: number; address: CustomerAddress | null } | null>(null);

    const [cart, setCart] = useState(initialCart);
    const [calendar, setCalendar] = useState<DeliverySlotCalendar | null>(null);
    const [slotsError, setSlotsError] = useState<string | null>(null);
    const [methodId, setMethodId] = useState<number | null>(methods[0]?.id ?? null);
    const [note, setNote] = useState("");
    const [stepError, setStepError] = useState<Partial<Record<StepError, string>>>({});
    const [problem, setProblem] = useState<SubmitProblem | null>(null);
    const [ratesError, setRatesError] = useState<string | null>(null);
    const [redirectingTo, setRedirectingTo] = useState<string | null>(null);
    const [showManualLink, setShowManualLink] = useState(false);
    const [ratesPending, startRates] = useTransition();
    const [slotPending, startSlot] = useTransition();
    const [placing, startPlacing] = useTransition();
    const idempotencyKey = useRef(newKey());

    const usingSaved = signedIn && selected !== null;
    const destination = usingSaved
        ? { regionId: selected.region_id ?? null, postcode: selected.postcode ?? "" }
        : { regionId: draft.regionId, postcode: draft.postcode };
    const selectedRate = cart.shipping_rates.find((r) => r.selected) ?? null;
    const method = methods.find((m) => m.id === methodId) ?? null;
    const needsShipping = cart.totals.needs_shipping;
    const blockers = cartBlockers(cart.items);
    const slotRequired = cart.delivery_slot?.required ?? false;
    const slotSelected = cart.delivery_slot?.selected ?? null;
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;

    const addressDone = usingSaved || Object.keys(validateAddressDraft(draft)).length === 0;
    const shippingDone = !needsShipping || (Boolean(selectedRate) && (!slotRequired || Boolean(slotSelected)));

    const loadSlots = useCallback(() => {
        startSlot(async () => {
            setSlotsError(null);
            const result = await run(() => loadDeliverySlots());
            if (result.ok) setCalendar(result.data);
            else setSlotsError(result.error);
        });
    }, [run]);

    const refreshRates = useCallback(
        (region: number, code: string) => {
            startRates(async () => {
                setRatesError(null);
                const postcode = asciiDigits(code).length === 10 ? code : "";
                const result = await run(() => setCartDestination({ regionId: region, postcode: postcode.trim() || null }));
                if (!result.ok) {
                    setRatesError(result.error);
                    return;
                }
                let next = result.data;
                if (!next.shipping_rates.some((r) => r.selected) && next.shipping_rates.length > 0) {
                    const picked = await run(() => selectShippingRate(next.shipping_rates[0]!.id));
                    if (picked.ok) next = picked.data;
                }
                setCart(next);
                setStepError((current) => ({ ...current, shipping: undefined }));
            });
        },
        [run],
    );

    /** Point the cart at the preselected destination once, so rates (and slots) are ready on arrival. */
    useEffect(() => {
        if (destination.regionId) refreshRates(destination.regionId, destination.postcode);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- run once on mount for the preselected destination
    }, []);

    /** The delivery calendar follows the selected rate: (re)load it whenever the rate changes. */
    const rateId = selectedRate?.id ?? null;
    useEffect(() => {
        if (rateId !== null && slotRequired) loadSlots();
    }, [rateId, slotRequired, loadSlots]);
    /** A calendar loaded for another rate is never shown. */
    const liveCalendar = calendar !== null && calendar.shipping_zone_method_id === rateId ? calendar : null;

    /** Guest → keep the typed address across the OTP reload. Signed in → file a stashed address. */
    useEffect(() => {
        const stash = readStash();
        if (!stash) return;
        if (!signedIn) {
            // oxlint-disable-next-line react/set-state-in-effect -- sessionStorage only exists after hydration, so the stashed draft can only be restored post-mount
            setDraft((current) => (current.addressLine1 ? current : stash));
            return;
        }
        writeStash(null);
        if (Object.keys(validateAddressDraft(stash)).length > 0) {
            setDraft(stash);
            return;
        }
        void run(() => saveAddress({ draft: { ...stash, isDefault: initialAddresses.length === 0 } })).then((result) => {
            if (!result.ok) {
                setDraft(stash);
                return;
            }
            setAddresses((list) => (list.some((a) => a.id === result.data.id) ? list : [result.data, ...list]));
            setSelected(result.data);
            if (result.data.region_id) refreshRates(result.data.region_id, result.data.postcode ?? "");
            toast({ tone: "success", title: ta("savedFromCheckout") });
        });
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- one-time hand-off of the guest's stashed address
    }, []);

    useEffect(() => {
        if (!signedIn && draft.addressLine1.trim() !== "") writeStash(draft);
    }, [draft, signedIn]);

    useEffect(() => {
        if (!redirectingTo) return;
        const timer = setTimeout(() => setShowManualLink(true), 6000);
        return () => clearTimeout(timer);
    }, [redirectingTo]);

    const changeDraft = (next: AddressDraft) => {
        const regionChanged = next.regionId !== draft.regionId;
        setDraft(next);
        setDraftMessages({});
        setStepError((current) => ({ ...current, address: undefined }));
        if (regionChanged && next.regionId) refreshRates(next.regionId, next.postcode);
    };

    const blurDraft = (field: AddressField) => {
        const error = validateAddressField(field, draft);
        setDraftErrors((current) => ({ ...current, [field]: error ?? undefined }));
        if (field === "postcode" && !error && draft.regionId && asciiDigits(draft.postcode) !== (cart.address.postcode ?? "")) {
            refreshRates(draft.regionId, draft.postcode);
        }
    };

    const chooseAddress = (address: CustomerAddress) => {
        setSelected(address);
        setPickerOpen(false);
        setStepError((current) => ({ ...current, address: undefined }));
        if (address.region_id) refreshRates(address.region_id, address.postcode ?? "");
        void run(() => chooseDeliverTo({ addressId: String(address.id) }));
    };

    const onAddressSaved = (address: CustomerAddress) => {
        setAddresses((list) => [address, ...list.filter((a) => a.id !== address.id)]);
        chooseAddress(address);
    };

    const pickSlot = (date: string, windowId: number) => {
        startSlot(async () => {
            const result = await run(() => selectDeliverySlot({ date, windowId }));
            if (result.ok) {
                setCart(result.data);
                setStepError((current) => ({ ...current, slot: undefined }));
                return;
            }
            if (result.cart) setCart(result.cart);
            toast({ tone: "error", title: result.error });
            loadSlots();
        });
    };

    const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });

    const onSubmit = (event?: FormEvent<HTMLFormElement>) => {
        event?.preventDefault();
        if (placing || redirectingTo) return;
        setProblem(null);
        const errors: Partial<Record<StepError, string>> = {};
        if (!usingSaved) {
            const found = validateAddressDraft(draft);
            setDraftErrors(found);
            const first = ADDRESS_FIELD_ORDER.find((field) => found[field]);
            if (first) {
                errors.address = t("errors.addressIncomplete");
                setStepError(errors);
                document.getElementById(`checkout-address-${first}`)?.focus();
                return;
            }
            if (!signedIn && email.trim() !== "" && !isEmail(email)) errors.email = t("errors.email");
        }
        if (needsShipping && !selectedRate) errors.shipping = t("errors.shippingRequired");
        else if (needsShipping && slotRequired && !slotSelected) errors.slot = td("required");
        if (!method) errors.payment = t("errors.paymentRequired");
        setStepError(errors);
        const firstStep = (["address", "email", "shipping", "slot", "payment"] as const).find((key) => errors[key]);
        if (firstStep) {
            scrollTo(
                firstStep === "slot" || firstStep === "shipping"
                    ? "shipping-step"
                    : firstStep === "payment"
                      ? "payment-step"
                      : "address-step",
            );
            return;
        }
        if (!methodId) return;
        startPlacing(async () => {
            const result = await run(() =>
                placeOrder({
                    destination: usingSaved
                        ? { savedAddressId: String(selected.id) }
                        : { address: draft, saveToBook: signedIn && saveToBook },
                    email,
                    paymentGatewayId: methodId,
                    note,
                    idempotencyKey: idempotencyKey.current,
                }),
            );
            if (!result.ok) {
                const field = addressFieldFor(result.field);
                if (field && !usingSaved) {
                    setDraftMessages({ [field]: result.error });
                    document.getElementById(`checkout-address-${field}`)?.focus();
                    return;
                }
                setProblem({ message: result.error, code: result.code, retryable: result.retryable });
                if (result.code === "E_DELIVERY_SLOT_UNAVAILABLE" || result.code === "E_DELIVERY_SLOT_REQUIRED") {
                    const fresh = await run(() => reloadCart());
                    if (fresh.ok) setCart(fresh.data);
                    loadSlots();
                    scrollTo("shipping-step");
                }
                if (
                    result.code === "E_PRICE_CHANGED" ||
                    result.code === "E_INSUFFICIENT_STOCK" ||
                    result.code === "E_OUT_OF_STOCK"
                ) {
                    const fresh = await run(() => reloadCart());
                    if (fresh.ok) setCart(fresh.data);
                }
                return;
            }
            writeStash(null);
            const { redirectUrl, orderNumber, orderKey, methodCode } = result.data;
            if (redirectUrl) {
                if (!isSafeRedirect(redirectUrl)) {
                    setProblem({ message: t("errors.redirectFailed"), code: "E_REDIRECT", retryable: true });
                    return;
                }
                setRedirectingTo(redirectUrl);
                window.location.assign(redirectUrl);
                return;
            }
            const qs = new URLSearchParams({
                order_number: String(orderNumber),
                ...(orderKey ? { order_key: orderKey } : {}),
                ...(methodCode ? { method: methodCode } : {}),
            });
            router.replace(`/checkout/success?${qs.toString()}`);
        });
    };

    const problemActions = (code: string | null, retryable: boolean): ReactNode => {
        if (code === "E_UNAUTHORIZED") {
            return (
                <Link href="/login?next=/checkout" className={buttonClass("outline", "sm")}>
                    {t("signInAgain")}
                </Link>
            );
        }
        if (
            code === "E_CART_EMPTY" ||
            code === "E_ORDER_EMPTY" ||
            code === "E_DRAFT_MISSING" ||
            code === "E_OUT_OF_STOCK" ||
            code === "E_INSUFFICIENT_STOCK" ||
            code === "E_PRODUCT_UNAVAILABLE"
        ) {
            return (
                <Link href="/cart" className={buttonClass("outline", "sm")}>
                    {t("reviewCart")}
                </Link>
            );
        }
        if (code === "E_PRICE_CHANGED") {
            return (
                <Button size="sm" variant="outline" onClick={() => onSubmit()}>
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

    const canPlace = blockers.length === 0 && methods.length > 0 && !ratesPending;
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
                        <Link href="/cart" className={buttonClass("outline", "sm")}>
                            {t("reviewCart")}
                        </Link>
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
                            {t("guestPrompt")} <span className="font-bold text-accent-ink">{t("signInToTrack")}</span>
                        </span>
                    </summary>
                    <div className="mt-4 max-w-md">
                        {/* Outside the checkout <form> on purpose: forms cannot nest. */}
                        <OtpForm next="/checkout" devInboxUrl={devInboxUrl} compact />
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
                        {usingSaved ? (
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
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() =>
                                                    destination.regionId &&
                                                    refreshRates(destination.regionId, destination.postcode)
                                                }
                                                loading={ratesPending}
                                            >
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
                                                onChange={() =>
                                                    startRates(async () => {
                                                        const result = await run(() => selectShippingRate(rate.id));
                                                        if (result.ok) setCart(result.data);
                                                        else {
                                                            if (result.cart) setCart(result.cart);
                                                            toast({ tone: "error", title: result.error });
                                                        }
                                                    })
                                                }
                                            >
                                                <span className="flex items-center justify-between gap-3">
                                                    <span className="font-semibold text-foreground">{rate.title}</span>
                                                    {rate.total === 0 ? (
                                                        <span className="text-sm font-bold text-success-ink">{t("free")}</span>
                                                    ) : (
                                                        <Price value={rate.total} className="text-sm font-bold text-foreground" />
                                                    )}
                                                </span>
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
                                                onChange={() => setMethodId(m.id)}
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
                                                    <dl className="mt-3 grid gap-1.5 rounded-md bg-muted p-3 text-xs">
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
                                <Link href="/cart" className="text-sm font-semibold text-accent-ink hover:underline">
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
                                <Notice
                                    tone={problem.code === "E_PRICE_CHANGED" ? "warning" : "danger"}
                                    action={problemActions(problem.code, problem.retryable)}
                                >
                                    {problem.message}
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
                            <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-ink" />
                                {t("terms")}
                            </p>
                        </div>
                    </SectionBoundary>
                </aside>
            </form>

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
