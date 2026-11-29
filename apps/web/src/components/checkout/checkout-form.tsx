"use client";

import { cn } from "@calibra/shared";
import {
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
import { type FormEvent, type ReactNode, useEffect, useRef, useState, useTransition } from "react";

import { reloadCart, selectShippingRate, setCartDestination } from "#/actions/cart";
import { placeOrder } from "#/actions/checkout";
import { OtpForm } from "#/components/auth/otp-form";
import { Totals } from "#/components/cart/totals";
import { Price, useMoney } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Button, buttonClass, Spinner } from "#/components/ui/button";
import { SectionBoundary } from "#/components/ui/error-boundary";
import { Checkbox, Field, Input, RadioCard, Select, Textarea } from "#/components/ui/field";
import { Badge, Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { cartBlockers } from "#/lib/cart";
import {
    type CheckoutField,
    type CheckoutValues,
    FIELD_ORDER,
    type FieldErrors,
    formFieldFor,
    isSafeRedirect,
    validateCheckout,
    validateField,
} from "#/lib/checkout-validation";
import type { Cart, CustomerAddress, PaymentMethod, Region } from "#/lib/data";
import { formatNumber, localDigits } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { useActionRunner } from "#/lib/use-action";

interface Contact {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
}

function Section({
    step,
    title,
    icon,
    done,
    children,
    aside,
}: {
    step: number;
    title: string;
    icon: ReactNode;
    done: boolean;
    children: ReactNode;
    aside?: ReactNode;
}) {
    const locale = useLocale();
    return (
        <section aria-labelledby={`step-${step}`} className="rounded-xl border border-border bg-surface p-5 shadow-card sm:p-6">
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

/**
 * One-page checkout. Contact (or OTP sign-in) → address → delivery rate → payment method → place
 * order, with a progress mark per step.
 *
 * Every field validates in place (Iranian mobile and 10-digit postal code formats, required fields)
 * on blur and again on submit, which focuses the first problem. Choosing the province asks the API
 * for delivery rates (a failure shows in the delivery step with a retry); choosing a rate updates the
 * API-computed totals. "Place order" sends one idempotency key per visit — a double click or a retry
 * can never create two orders — then hands the browser to the PSP (with a manual link if the
 * redirect stalls) or to the result page for offline methods. Server refusals are explained where
 * they happen: a field error on the field, price changes refresh the totals, stock problems link
 * back to the cart, an expired session links to sign-in.
 */
export function CheckoutForm({
    initialCart,
    regions,
    methods,
    addresses,
    contact,
    signedInAs,
    devInboxUrl,
}: {
    initialCart: Cart;
    regions: Region[];
    methods: PaymentMethod[];
    addresses: CustomerAddress[];
    contact: Contact;
    signedInAs: string | null;
    devInboxUrl: string | null;
}) {
    const t = useTranslations("checkout");
    const te = useTranslations("checkout.errors");
    const tc = useTranslations("common");
    const locale = useLocale();
    const router = useRouter();
    const toast = useToast();
    const run = useActionRunner();
    const { format } = useMoney();
    const defaultAddress = addresses.find((a) => a.is_default) ?? addresses[0];
    const [cart, setCart] = useState(initialCart);
    const [values, setValues] = useState<CheckoutValues>(() => ({
        firstName: contact.firstName,
        lastName: contact.lastName,
        phone: contact.phone,
        email: contact.email,
        region: initialCart.address.region_id ? String(initialCart.address.region_id) : "",
        city: defaultAddress?.city ?? "",
        addressLine1: defaultAddress?.address_line_1 ?? "",
        addressLine2: defaultAddress?.address_line_2 ?? "",
        postcode: initialCart.address.postcode ?? defaultAddress?.postcode ?? "",
        note: "",
    }));
    const [errors, setErrors] = useState<FieldErrors>({});
    const [methodId, setMethodId] = useState<number | null>(methods[0]?.id ?? null);
    const [problem, setProblem] = useState<SubmitProblem | null>(null);
    const [ratesError, setRatesError] = useState<string | null>(null);
    const [saveAddress, setSaveAddress] = useState(false);
    const [redirectingTo, setRedirectingTo] = useState<string | null>(null);
    const [showManualLink, setShowManualLink] = useState(false);
    const [ratesPending, startRates] = useTransition();
    const [placing, startPlacing] = useTransition();
    const idempotencyKey = useRef(newKey());
    const formRef = useRef<HTMLFormElement>(null);

    const selectedRate = cart.shipping_rates.find((r) => r.selected) ?? null;
    const method = methods.find((m) => m.id === methodId) ?? null;
    const needsShipping = cart.totals.needs_shipping;
    const blockers = cartBlockers(cart.items);
    const regionId = Number(values.region) || null;

    const contactDone = ["firstName", "lastName", "phone"].every((f) => !validateField(f as keyof CheckoutValues, values));
    const addressDone = ["region", "city", "addressLine1", "postcode"].every(
        (f) => !validateField(f as keyof CheckoutValues, values),
    );
    const shippingDone = !needsShipping || Boolean(selectedRate);

    const refreshRates = (region: number, code: string) => {
        startRates(async () => {
            setRatesError(null);
            const result = await run(() => setCartDestination({ regionId: region, postcode: code.trim() || null }));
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
            setErrors((current) => ({ ...current, shippingRate: undefined }));
        });
    };

    useEffect(() => {
        if (initialCart.address.region_id) refreshRates(initialCart.address.region_id, initialCart.address.postcode ?? "");
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- run once on mount to restore the rates for a region the cart already carries
    }, []);

    useEffect(() => {
        if (!redirectingTo) return;
        const timer = setTimeout(() => setShowManualLink(true), 6000);
        return () => clearTimeout(timer);
    }, [redirectingTo]);

    const set = (field: keyof CheckoutValues, value: string) => {
        setValues((current) => ({ ...current, [field]: value }));
        if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
    };

    const blur = (field: keyof CheckoutValues) => {
        const error = validateField(field, values);
        setErrors((current) => ({ ...current, [field]: error ?? undefined }));
        /** Delivery zones can be postcode-scoped: a corrected postcode re-asks the API for rates. */
        if (field === "postcode" && !error && regionId && values.postcode.trim() !== (cart.address.postcode ?? "")) {
            refreshRates(regionId, values.postcode);
        }
    };

    const fillFrom = (address: CustomerAddress) => {
        const next: CheckoutValues = {
            ...values,
            firstName: address.first_name ?? values.firstName,
            lastName: address.last_name ?? values.lastName,
            phone: address.phone ?? values.phone,
            city: address.city ?? "",
            addressLine1: address.address_line_1 ?? "",
            addressLine2: address.address_line_2 ?? "",
            postcode: address.postcode ?? "",
            region: address.region_id ? String(address.region_id) : values.region,
        };
        setValues(next);
        setErrors({});
        if (address.region_id) refreshRates(address.region_id, address.postcode ?? "");
    };

    const focusField = (field: CheckoutField) => {
        const id =
            field === "region"
                ? "region"
                : field === "shippingRate"
                  ? "shipping-step"
                  : field === "paymentMethod"
                    ? "payment-step"
                    : field;
        const element = document.getElementById(id);
        element?.scrollIntoView({ behavior: "smooth", block: "center" });
        if (
            element instanceof HTMLInputElement ||
            element instanceof HTMLSelectElement ||
            element instanceof HTMLTextAreaElement
        ) {
            element.focus({ preventScroll: true });
        }
    };

    const fieldError = (field: CheckoutField) => {
        const key = errors[field];
        if (!key) return null;
        return key.startsWith("api:") ? key.slice(4) : te(key);
    };

    const onSubmit = (event?: FormEvent<HTMLFormElement>) => {
        event?.preventDefault();
        if (placing || redirectingTo) return;
        setProblem(null);
        const found = validateCheckout(values, { needsShipping, hasRate: Boolean(selectedRate), hasMethod: Boolean(method) });
        setErrors(found);
        const first = FIELD_ORDER.find((field) => found[field]);
        if (first) {
            focusField(first);
            return;
        }
        if (!regionId || !methodId) return;
        startPlacing(async () => {
            const result = await run(() =>
                placeOrder({
                    address: {
                        firstName: values.firstName,
                        lastName: values.lastName,
                        phone: values.phone,
                        email: values.email,
                        regionId,
                        city: values.city,
                        addressLine1: values.addressLine1,
                        addressLine2: values.addressLine2,
                        postcode: values.postcode,
                    },
                    paymentGatewayId: methodId,
                    note: values.note,
                    saveAddress,
                    idempotencyKey: idempotencyKey.current,
                }),
            );
            if (!result.ok) {
                const field = formFieldFor(result.field);
                if (field) {
                    setErrors((current) => ({ ...current, [field]: `api:${result.error}` }));
                    focusField(field);
                    return;
                }
                setProblem({ message: result.error, code: result.code, retryable: result.retryable });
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
            const { redirectUrl, orderNumber, orderKey, methodCode } = result.data;
            if (redirectUrl) {
                if (!isSafeRedirect(redirectUrl)) {
                    setProblem({ message: te("redirectFailed"), code: "E_REDIRECT", retryable: true });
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

    const textField = (
        field: keyof CheckoutValues,
        props: {
            label: string;
            optional?: boolean;
            hint?: string;
            className?: string;
            type?: string;
            inputMode?: "text" | "tel" | "numeric" | "email";
            autoComplete?: string;
            ltr?: boolean;
            maxLength?: number;
            placeholder?: string;
        },
    ) => (
        <Field
            label={props.label}
            htmlFor={field}
            hint={props.hint}
            error={fieldError(field)}
            optionalLabel={props.optional ? tc("optional") : undefined}
            className={props.className}
        >
            <Input
                id={field}
                name={field}
                type={props.type ?? "text"}
                inputMode={props.inputMode}
                autoComplete={props.autoComplete}
                dir={props.ltr ? "ltr" : undefined}
                maxLength={props.maxLength}
                placeholder={props.placeholder}
                value={values[field]}
                onChange={(event) => set(field, event.target.value)}
                onBlur={() => blur(field)}
                aria-invalid={errors[field] ? true : undefined}
                aria-describedby={errors[field] ? `${field}-error` : props.hint ? `${field}-hint` : undefined}
                aria-required={props.optional ? undefined : true}
                className={props.ltr ? "text-start" : undefined}
            />
        </Field>
    );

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
            {!signedInAs ? (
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
                    <p className="mt-3 text-xs text-muted-foreground">{t("guestContinue")}</p>
                </details>
            ) : null}
            <form ref={formRef} onSubmit={onSubmit} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-8">
                <fieldset disabled={placing || Boolean(redirectingTo)} className="min-w-0 space-y-5">
                    <legend className="sr-only">{t("title")}</legend>
                    <Section step={1} title={t("contact")} icon={<UserRound aria-hidden="true" />} done={contactDone}>
                        {signedInAs ? (
                            <p className="mb-4 text-sm text-muted-foreground">
                                {t("signedInAs", { who: localDigits(signedInAs, locale) })}
                            </p>
                        ) : null}
                        <div className="grid gap-4 sm:grid-cols-2">
                            {textField("firstName", { label: t("firstName"), autoComplete: "given-name", maxLength: 80 })}
                            {textField("lastName", { label: t("lastName"), autoComplete: "family-name", maxLength: 80 })}
                            {textField("phone", {
                                label: t("phone"),
                                type: "tel",
                                inputMode: "tel",
                                autoComplete: "tel",
                                ltr: true,
                                placeholder: "09xxxxxxxxx",
                                hint: t("phoneHint"),
                            })}
                            {textField("email", {
                                label: t("email"),
                                type: "email",
                                inputMode: "email",
                                autoComplete: "email",
                                ltr: true,
                                optional: true,
                            })}
                        </div>
                    </Section>

                    <Section step={2} title={t("address")} icon={<MapPin aria-hidden="true" />} done={addressDone}>
                        {addresses.length > 0 ? (
                            <div className="mb-5 space-y-2.5">
                                <p className="text-sm font-semibold text-foreground">{t("savedAddresses")}</p>
                                <ul className="grid gap-2 sm:grid-cols-2">
                                    {addresses.map((address) => (
                                        <li key={address.id}>
                                            <button
                                                type="button"
                                                onClick={() => fillFrom(address)}
                                                className="w-full rounded-lg border border-border-strong bg-surface p-3 text-start text-sm transition hover:border-accent-ink hover:bg-accent-soft"
                                            >
                                                <span className="block font-semibold text-foreground">
                                                    {address.label || `${address.first_name} ${address.last_name}`}
                                                </span>
                                                <span className="line-clamp-1 text-muted-foreground">
                                                    {address.city}، {address.address_line_1}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label={t("province")} htmlFor="region" error={fieldError("region")}>
                                <Select
                                    id="region"
                                    name="region"
                                    value={values.region}
                                    aria-invalid={errors.region ? true : undefined}
                                    aria-describedby={errors.region ? "region-error" : undefined}
                                    aria-required
                                    onChange={(event) => {
                                        set("region", event.target.value);
                                        const value = Number(event.target.value) || null;
                                        if (value) refreshRates(value, values.postcode);
                                    }}
                                >
                                    <option value="">{t("chooseProvince")}</option>
                                    {regions.map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                            {textField("city", { label: t("city"), autoComplete: "address-level2", maxLength: 120 })}
                            {textField("addressLine1", {
                                label: t("addressLine"),
                                autoComplete: "street-address",
                                maxLength: 255,
                                className: "sm:col-span-2",
                                placeholder: t("addressPlaceholder"),
                            })}
                            {textField("addressLine2", { label: t("addressLine2"), optional: true, maxLength: 255 })}
                            {textField("postcode", {
                                label: t("postcode"),
                                inputMode: "numeric",
                                autoComplete: "postal-code",
                                ltr: true,
                                maxLength: 12,
                                hint: t("postcodeHint"),
                            })}
                        </div>
                        {signedInAs ? (
                            <Checkbox
                                label={t("saveAddress")}
                                checked={saveAddress}
                                onChange={(event) => setSaveAddress(event.target.checked)}
                                className="mt-4"
                            />
                        ) : null}
                    </Section>

                    {needsShipping ? (
                        <Section
                            step={3}
                            title={t("shipping")}
                            icon={<Truck aria-hidden="true" />}
                            done={shippingDone}
                            aside={ratesPending ? <Spinner className="text-muted-foreground" /> : null}
                        >
                            <div id="shipping-step" tabIndex={-1} className="outline-none">
                                {ratesError ? (
                                    <Notice
                                        tone="danger"
                                        title={t("ratesFailed")}
                                        action={
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => regionId && refreshRates(regionId, values.postcode)}
                                                loading={ratesPending}
                                            >
                                                <RotateCcw aria-hidden="true" className="size-4" />
                                                {tc("retry")}
                                            </Button>
                                        }
                                    >
                                        {ratesError}
                                    </Notice>
                                ) : !regionId ? (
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
                                {errors.shippingRate ? (
                                    <p role="alert" className="mt-2 text-xs text-danger-ink">
                                        {fieldError("shippingRate")}
                                    </p>
                                ) : null}
                            </div>
                        </Section>
                    ) : null}

                    <Section
                        step={needsShipping ? 4 : 3}
                        title={t("payment")}
                        icon={<Wallet aria-hidden="true" />}
                        done={Boolean(method)}
                    >
                        <div id="payment-step" tabIndex={-1} className="outline-none">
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
                            {errors.paymentMethod ? (
                                <p role="alert" className="mt-2 text-xs text-danger-ink">
                                    {fieldError("paymentMethod")}
                                </p>
                            ) : null}
                        </div>
                        <Field label={t("note")} htmlFor="note" optionalLabel={tc("optional")} className="mt-5">
                            <Textarea
                                id="note"
                                name="note"
                                maxLength={2000}
                                placeholder={t("notePlaceholder")}
                                value={values.note}
                                onChange={(event) => set("note", event.target.value)}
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
        </div>
    );
}
