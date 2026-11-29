"use client";

import { cn } from "@calibra/shared";
import { CreditCard, Landmark, LockKeyhole, MapPin, Truck, UserRound, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useRef, useState, useTransition } from "react";

import { selectShippingRate, setCartDestination } from "#/actions/cart";
import { placeOrder } from "#/actions/checkout";
import { OtpForm } from "#/components/auth/otp-form";
import { Totals } from "#/components/cart/totals";
import { Price, useMoney } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Button } from "#/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "#/components/ui/field";
import { Badge, Notice } from "#/components/ui/misc";
import type { Cart, CustomerAddress, PaymentMethod, Region } from "#/lib/data";
import { formatNumber, localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";

interface Contact {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
}

function Section({ step, title, icon, children }: { step: number; title: string; icon: ReactNode; children: ReactNode }) {
    const locale = useLocale();
    return (
        <section aria-labelledby={`step-${step}`} className="rounded-(--radius-card) border border-border bg-surface p-5 sm:p-6">
            <h2 id={`step-${step}`} className="mb-5 flex items-center gap-3 text-lg font-extrabold text-foreground">
                <span className="grid size-9 place-items-center rounded-xl bg-accent-soft text-accent">{icon}</span>
                <span className="text-sm text-muted-foreground">{formatNumber(step, locale)}.</span>
                {title}
            </h2>
            {children}
        </section>
    );
}

function newKey(): string {
    return typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * One-page checkout. Contact (or OTP sign-in) → address → delivery rate → payment method → place
 * order. Choosing the province asks the API which shipping rates apply; choosing a rate updates the
 * API-computed totals. "Place order" sends one idempotency key per visit, so a double click or a
 * retried request can never create two orders, then hands the browser to the PSP's hosted page (or
 * to the result page for cash-on-delivery / bank transfer).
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
    const tc = useTranslations("common");
    const locale = useLocale();
    const router = useRouter();
    const { format } = useMoney();
    const [cart, setCart] = useState(initialCart);
    const [regionId, setRegionId] = useState<number | null>(initialCart.address.region_id);
    const [postcode, setPostcode] = useState(initialCart.address.postcode ?? "");
    const [methodId, setMethodId] = useState<number | null>(methods[0]?.id ?? null);
    const [error, setError] = useState<string | null>(null);
    const [ratesPending, startRates] = useTransition();
    const [placing, startPlacing] = useTransition();
    const idempotencyKey = useRef(newKey());
    const formRef = useRef<HTMLFormElement>(null);

    const selectedRate = cart.shipping_rates.find((r) => r.selected) ?? null;
    const method = methods.find((m) => m.id === methodId) ?? null;
    const needsShipping = cart.totals.needs_shipping;

    const refreshRates = (region: number, code: string) => {
        startRates(async () => {
            const result = await setCartDestination({ regionId: region, postcode: code.trim() || null });
            if (!result.ok) return setError(result.error);
            let next = result.data;
            if (!next.shipping_rates.some((r) => r.selected) && next.shipping_rates.length > 0) {
                const picked = await selectShippingRate(next.shipping_rates[0]!.id);
                if (picked.ok) next = picked.data;
            }
            setError(null);
            setCart(next);
        });
    };

    useEffect(() => {
        if (initialCart.address.region_id) refreshRates(initialCart.address.region_id, initialCart.address.postcode ?? "");
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- run once on mount to restore the rates for a region the cart already carries
    }, []);

    const fillFrom = (address: CustomerAddress) => {
        const form = formRef.current;
        if (!form) return;
        const set = (name: string, value: string | null | undefined) => {
            const field = form.elements.namedItem(name) as HTMLInputElement | null;
            if (field) field.value = value ?? "";
        };
        set("firstName", address.first_name);
        set("lastName", address.last_name);
        set("phone", address.phone);
        set("city", address.city);
        set("addressLine1", address.address_line_1);
        set("addressLine2", address.address_line_2);
        set("postcode", address.postcode);
        setPostcode(address.postcode ?? "");
        if (address.region_id) {
            setRegionId(address.region_id);
            refreshRates(address.region_id, address.postcode ?? "");
        }
    };

    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (placing) return;
        const data = new FormData(event.currentTarget);
        if (!regionId || !methodId) return;
        setError(null);
        startPlacing(async () => {
            const result = await placeOrder({
                address: {
                    firstName: String(data.get("firstName") ?? ""),
                    lastName: String(data.get("lastName") ?? ""),
                    phone: String(data.get("phone") ?? ""),
                    email: String(data.get("email") ?? ""),
                    regionId,
                    city: String(data.get("city") ?? ""),
                    addressLine1: String(data.get("addressLine1") ?? ""),
                    addressLine2: String(data.get("addressLine2") ?? ""),
                    postcode: String(data.get("postcode") ?? ""),
                },
                paymentGatewayId: methodId,
                note: String(data.get("note") ?? ""),
                saveAddress: data.get("saveAddress") === "1",
                idempotencyKey: idempotencyKey.current,
            });
            if (!result.ok) {
                setError(result.error);
                if (result.code === "E_PRICE_CHANGED") router.refresh();
                return;
            }
            const { redirectUrl, orderNumber, orderKey, methodCode } = result.data;
            if (redirectUrl) {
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

    const canPlace = Boolean(regionId) && Boolean(methodId) && (!needsShipping || Boolean(selectedRate)) && !ratesPending;

    return (
        <div className="space-y-6">
            {!signedInAs ? (
                <details className="rounded-(--radius-card) border border-dashed border-accent/40 bg-accent-soft p-5 lg:max-w-[calc(100%-25.5rem)]">
                    <summary className="cursor-pointer text-sm leading-7 text-foreground">
                        {t("guestPrompt")} <span className="font-bold text-accent">{t("signInToTrack")}</span>
                    </summary>
                    <div className="mt-4 max-w-md">
                        {/* Outside the checkout <form> on purpose: forms cannot nest. */}
                        <OtpForm next="/checkout" devInboxUrl={devInboxUrl} compact />
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">{t("guestContinue")}</p>
                </details>
            ) : null}
            <form ref={formRef} onSubmit={onSubmit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
                <div className="space-y-6">
                    <Section step={1} title={t("contact")} icon={<UserRound aria-hidden="true" className="size-4.5" />}>
                        {signedInAs ? (
                            <p className="mb-4 text-sm text-muted-foreground">
                                {t("signedInAs", { who: localDigits(signedInAs, locale) })}
                            </p>
                        ) : null}
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label={t("firstName")} htmlFor="firstName">
                                <Input
                                    id="firstName"
                                    name="firstName"
                                    required
                                    maxLength={80}
                                    autoComplete="given-name"
                                    defaultValue={contact.firstName}
                                />
                            </Field>
                            <Field label={t("lastName")} htmlFor="lastName">
                                <Input
                                    id="lastName"
                                    name="lastName"
                                    required
                                    maxLength={80}
                                    autoComplete="family-name"
                                    defaultValue={contact.lastName}
                                />
                            </Field>
                            <Field label={t("phone")} htmlFor="phone">
                                <Input
                                    id="phone"
                                    name="phone"
                                    type="tel"
                                    inputMode="tel"
                                    required
                                    autoComplete="tel"
                                    dir="ltr"
                                    defaultValue={contact.phone}
                                    placeholder="09xxxxxxxxx"
                                    className="text-start"
                                />
                            </Field>
                            <Field label={t("email")} htmlFor="email" optionalLabel={tc("optional")}>
                                <Input
                                    id="email"
                                    name="email"
                                    type="email"
                                    autoComplete="email"
                                    dir="ltr"
                                    defaultValue={contact.email}
                                    className="text-start"
                                />
                            </Field>
                        </div>
                    </Section>

                    <Section step={2} title={t("address")} icon={<MapPin aria-hidden="true" className="size-4.5" />}>
                        {addresses.length > 0 ? (
                            <div className="mb-5 space-y-2">
                                <p className="text-sm font-bold text-foreground">{t("savedAddresses")}</p>
                                <ul className="grid gap-2 sm:grid-cols-2">
                                    {addresses.map((address) => (
                                        <li key={address.id}>
                                            <button
                                                type="button"
                                                onClick={() => fillFrom(address)}
                                                className="w-full rounded-2xl border border-border bg-background p-3 text-start text-sm transition hover:border-accent"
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
                            <Field label={t("province")} htmlFor="region">
                                <Select
                                    id="region"
                                    name="region"
                                    required
                                    value={regionId ?? ""}
                                    onChange={(event) => {
                                        const value = Number(event.target.value) || null;
                                        setRegionId(value);
                                        if (value) refreshRates(value, postcode);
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
                            <Field label={t("city")} htmlFor="city">
                                <Input id="city" name="city" required maxLength={120} autoComplete="address-level2" />
                            </Field>
                            <Field label={t("addressLine")} htmlFor="addressLine1" className="sm:col-span-2">
                                <Input
                                    id="addressLine1"
                                    name="addressLine1"
                                    required
                                    maxLength={255}
                                    autoComplete="street-address"
                                />
                            </Field>
                            <Field label={t("addressLine2")} htmlFor="addressLine2" optionalLabel={tc("optional")}>
                                <Input id="addressLine2" name="addressLine2" maxLength={255} />
                            </Field>
                            <Field label={t("postcode")} htmlFor="postcode" hint={t("postcodeHint")}>
                                <Input
                                    id="postcode"
                                    name="postcode"
                                    inputMode="numeric"
                                    dir="ltr"
                                    maxLength={10}
                                    pattern="[0-9۰-۹]{10}"
                                    autoComplete="postal-code"
                                    value={postcode}
                                    onChange={(event) => setPostcode(event.target.value)}
                                    onBlur={() => regionId && postcode.trim().length === 10 && refreshRates(regionId, postcode)}
                                    className="text-start"
                                />
                            </Field>
                        </div>
                        {signedInAs ? <Checkbox name="saveAddress" value="1" label={tc("save")} className="mt-4" /> : null}
                    </Section>

                    {needsShipping ? (
                        <Section step={3} title={t("shipping")} icon={<Truck aria-hidden="true" className="size-4.5" />}>
                            {!regionId ? (
                                <p className="text-sm text-muted-foreground">{t("shippingNeedsAddress")}</p>
                            ) : ratesPending && cart.shipping_rates.length === 0 ? (
                                <p className="text-sm text-muted-foreground">{tc("loading")}</p>
                            ) : cart.shipping_rates.length === 0 ? (
                                <Notice tone="warning">{t("noShipping")}</Notice>
                            ) : (
                                <fieldset className="grid gap-2" aria-busy={ratesPending || undefined}>
                                    <legend className="sr-only">{t("shipping")}</legend>
                                    {cart.shipping_rates.map((rate) => (
                                        <label
                                            key={rate.id}
                                            className={cn(
                                                "flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-4 transition",
                                                rate.selected
                                                    ? "border-accent bg-accent-soft"
                                                    : "border-border hover:border-accent/50",
                                            )}
                                        >
                                            <input
                                                type="radio"
                                                name="shippingRate"
                                                checked={rate.selected}
                                                onChange={() =>
                                                    startRates(async () => {
                                                        const result = await selectShippingRate(rate.id);
                                                        if (result.ok) setCart(result.data);
                                                        else setError(result.error);
                                                    })
                                                }
                                                className="size-4.5 accent-(--color-accent)"
                                            />
                                            <span className="flex-1 font-semibold text-foreground">{rate.title}</span>
                                            <Price value={rate.total} className="text-sm font-bold" />
                                        </label>
                                    ))}
                                </fieldset>
                            )}
                        </Section>
                    ) : null}

                    <Section
                        step={needsShipping ? 4 : 3}
                        title={t("payment")}
                        icon={<Wallet aria-hidden="true" className="size-4.5" />}
                    >
                        {methods.length === 0 ? (
                            <Notice tone="warning">{t("noPayment")}</Notice>
                        ) : (
                            <fieldset className="grid gap-2">
                                <legend className="sr-only">{t("payment")}</legend>
                                {methods.map((m) => {
                                    const Icon =
                                        m.kind === "redirect" ? CreditCard : m.code === "bank_transfer" ? Landmark : Wallet;
                                    const active = m.id === methodId;
                                    return (
                                        <label
                                            key={m.id}
                                            className={cn(
                                                "block cursor-pointer rounded-2xl border-2 p-4 transition",
                                                active ? "border-accent bg-accent-soft" : "border-border hover:border-accent/50",
                                            )}
                                        >
                                            <span className="flex items-center gap-3">
                                                <input
                                                    type="radio"
                                                    name="paymentMethod"
                                                    value={m.id}
                                                    checked={active}
                                                    onChange={() => setMethodId(m.id)}
                                                    className="size-4.5 accent-(--color-accent)"
                                                />
                                                <Icon aria-hidden="true" className="size-5 text-accent" />
                                                <span className="flex-1 font-semibold text-foreground">{m.name}</span>
                                                {m.test_mode ? <Badge tone="warning">{t("testMode")}</Badge> : null}
                                            </span>
                                            {active && m.kind === "redirect" ? (
                                                <span className="mt-2 block text-xs text-muted-foreground">
                                                    {t("redirectNote")}
                                                </span>
                                            ) : null}
                                            {active && m.instructions && (m.instructions.iban || m.instructions.account_name) ? (
                                                <dl className="mt-3 grid gap-1 rounded-xl bg-background p-3 text-xs">
                                                    {m.instructions.iban ? (
                                                        <div className="flex justify-between gap-3">
                                                            <dt className="text-muted-foreground">{t("iban")}</dt>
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
                                        </label>
                                    );
                                })}
                            </fieldset>
                        )}
                        <Field label={t("note")} htmlFor="note" optionalLabel={tc("optional")} className="mt-5">
                            <Textarea id="note" name="note" maxLength={2000} placeholder={t("notePlaceholder")} />
                        </Field>
                    </Section>
                </div>

                <aside className="space-y-4 lg:sticky lg:top-28 lg:self-start">
                    <div className="space-y-5 rounded-(--radius-card) border border-border bg-surface p-5 shadow-(--shadow-card) sm:p-6">
                        <h2 className="text-lg font-extrabold text-foreground">{tc("cart")}</h2>
                        <ul className="max-h-72 space-y-3 overflow-y-auto">
                            {cart.items.map((line) => (
                                <li key={line.id} className="flex items-center gap-3">
                                    <span className="relative size-14 shrink-0 overflow-hidden rounded-xl border border-border bg-muted">
                                        <ProductImage src={line.image} alt={line.name ?? ""} sizes="56px" />
                                        <span className="absolute -top-1 -end-1 grid min-w-5 place-items-center rounded-full bg-foreground px-1 text-[11px] leading-5 font-bold text-background">
                                            {formatNumber(line.quantity, locale)}
                                        </span>
                                    </span>
                                    <span className="line-clamp-2 flex-1 text-sm text-foreground">{line.name}</span>
                                    <Price value={line.price} className="text-xs font-semibold text-muted-foreground" />
                                </li>
                            ))}
                        </ul>
                        <Totals totals={cart.totals} shippingKnown={Boolean(selectedRate)} showShipping={needsShipping} />
                        {error ? <Notice tone="danger">{error}</Notice> : null}
                        <Button
                            type="submit"
                            size="lg"
                            className="w-full"
                            loading={placing}
                            disabled={!canPlace || methods.length === 0}
                        >
                            {!placing ? <LockKeyhole aria-hidden="true" className="size-4.5" /> : null}
                            {placing
                                ? t("placing")
                                : method?.kind === "redirect"
                                  ? t("pay", { amount: format(cart.totals.grand_total) })
                                  : t("placeOrder")}
                        </Button>
                        <p className="text-center text-xs text-muted-foreground">{t("terms")}</p>
                    </div>
                </aside>
            </form>
        </div>
    );
}
