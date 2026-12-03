"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Field, FieldGrid } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { LeaveGuardBoundary, useLeaveGuardController } from "#/components/record/leave-guard";
import { RecordCard } from "#/components/record/record-card";
import { RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError } from "#/components/record/record-states";
import { SettingRow } from "#/components/record/setting-row";
import { Button, IconButton } from "#/components/ui/button";
import type { ComboboxOption } from "#/components/ui/combobox";
import { MultiCombobox } from "#/components/ui/combobox/multi-combobox";
import { Input } from "#/components/ui/input";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { Trash2 } from "#/icons";
import { toAdminCustomer } from "#/lib/adapters/customers";
import { formatPhone } from "#/lib/customer-display";
import { formatCountry, formatMoney } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useAttributeTermsMap, useProductVariations } from "#/lib/products/queries";
import { apiGet, proxyErrorMessage } from "#/lib/queries/api-client";
import {
    useAddOrderNote,
    useAddOrderShippingLine,
    useApplyOrderCoupon,
    useCreateOrder,
    useRecalculateOrderTotals,
    useUpdateOrderStatus,
} from "#/lib/queries/orders";
import { usePaymentGateways } from "#/lib/queries/payments";
import { type AdminShippingMethod, useShippingMethods } from "#/lib/queries/shipping";
import type { MoneyMinor } from "#/lib/types";
import { methodLogoCode } from "#/views/store-config/shipping/method-delivery";

import {
    EMPTY_ADDRESS,
    type NewOrderAddress,
    type NewOrderLine,
    type NewOrderState,
    newOrderBlocker,
    newOrderBody,
    newOrderEstimate,
    newOrderFollowUps,
} from "./new-order-form";

const COUNTRY_OPTIONS = ["IR", "TR", "AE", "DE"] as const;

interface PaymentMethod {
    id: number;
    code: string;
    title: string;
}

/**
 * `/orders/new` (`docs/detail-pages.md` §4.B): archetype A. Loads the payment methods, then mounts
 * {@link NewOrderForm} so its defaults seed from real data.
 */
export function NewOrder() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Orders.new");
    const { data: gateways, isPending, refetch, isRefetching } = usePaymentGateways();

    const paymentMethods = useMemo<PaymentMethod[]>(() => {
        const all = gateways ?? [];
        const enabled = all.filter((gateway) => gateway.enabled);
        return (enabled.length > 0 ? enabled : all).map((gateway) => ({
            id: gateway.id,
            code: gateway.code,
            title: gateway.title[locale === "fa" ? "fa" : "en"],
        }));
    }, [gateways, locale]);

    if (isPending) return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={1} />;
    if (gateways === undefined) {
        return (
            <RecordPage
                archetype="single"
                header={{ title: t("title"), back: { href: "/orders", label: t("backToOrders") }, sticky: false }}
                main={<RecordLoadError onRetry={() => void refetch()} isRetrying={isRefetching} />}
            />
        );
    }
    return <NewOrderForm paymentMethods={paymentMethods} />;
}

interface ProductHit {
    id: number;
    name: string | null;
    sku: string | null;
    featured_image_url: string | null;
    regular_price: number | null;
    sale_price: number | null;
}

let lineSeq = 0;

/**
 * The manual order (§4.B), read top-down as the operator builds it: who it's for, what they buy,
 * where it goes, notes; the aside sums it up and holds payment and the coupon. «ثبت سفارش» creates
 * the draft, adds the shipping line and coupon, recalculates, moves it to pending and posts the
 * internal note, in that order, then opens the order. «ذخیره به‌عنوان پیش‌نویس» stops before pending.
 */
function NewOrderForm({ paymentMethods }: { paymentMethods: PaymentMethod[] }) {
    const t = useTranslations("Orders.new");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const searchParams = useSearchParams();
    const presetCustomer = Number(searchParams?.get("customer") ?? "");

    const [state, setState] = useState<NewOrderState>(() => ({
        customerId: Number.isInteger(presetCustomer) && presetCustomer > 0 ? presetCustomer : null,
        guest: false,
        contact: { first_name: "", last_name: "", phone: "", email: "" },
        lines: [],
        shipping: { ...EMPTY_ADDRESS },
        billingDiffers: false,
        billing: { ...EMPTY_ADDRESS },
        paymentGatewayId: paymentMethods[0]?.id ?? null,
        shippingMethodCode: null,
        shippingTotalMinor: 0,
        couponCode: "",
        customerNote: "",
        internalNote: "",
    }));
    const [touched, setTouched] = useState(false);
    const [busy, setBusy] = useState<"place" | "draft" | null>(null);
    const guard = useLeaveGuardController(touched && busy === null);

    const patch = useCallback((next: Partial<NewOrderState>) => {
        setTouched(true);
        setState((current) => ({ ...current, ...next }));
    }, []);

    const create = useCreateOrder();
    const addShipping = useAddOrderShippingLine();
    const applyCoupon = useApplyOrderCoupon();
    const recalc = useRecalculateOrderTotals();
    const setStatus = useUpdateOrderStatus();
    const addNote = useAddOrderNote();
    const methods = useShippingMethods();

    const placeBlocker = newOrderBlocker(state, "place");
    const draftBlocker = newOrderBlocker(state, "draft");

    const submit = async (mode: "place" | "draft") => {
        if (newOrderBlocker(state, mode) !== null) return;
        setBusy(mode);
        let orderId: number | null = null;
        try {
            const created = await create.mutateAsync(newOrderBody(state));
            orderId = Number(created.data.id);
            const method = (methods.data ?? []).find((row) => row.code === state.shippingMethodCode);
            for (const step of newOrderFollowUps(state, mode)) {
                if (step === "shipping" && state.shippingMethodCode !== null) {
                    await addShipping.mutateAsync({
                        id: orderId,
                        method_code: state.shippingMethodCode,
                        title: method?.title ?? state.shippingMethodCode,
                        total_minor: Math.max(0, state.shippingTotalMinor),
                    });
                } else if (step === "coupon") {
                    await applyCoupon.mutateAsync({ id: orderId, code: state.couponCode.trim() });
                } else if (step === "recalculate") {
                    await recalc.mutateAsync({ id: orderId });
                } else if (step === "pending") {
                    await setStatus.mutateAsync({ id: orderId, to_status: "pending" });
                } else if (step === "note") {
                    await addNote.mutateAsync({ order_id: orderId, body: state.internalNote.trim(), visibility: "internal" });
                }
            }
            toast.add({ title: mode === "place" ? t("placed") : t("draftSaved"), timeout: 2500, data: { tone: "success" } });
            const id = orderId;
            await guard.leave(() => router.replace(`/orders/${id}` as never));
        } catch (error) {
            const reason = proxyErrorMessage(error);
            toast.add({
                title: orderId === null ? t("createFailed") : t("followUpFailed"),
                description: reason ?? undefined,
                timeout: 6000,
                data: { tone: "error" },
            });
            if (orderId !== null) {
                const id = orderId;
                await guard.leave(() => router.replace(`/orders/${id}` as never));
            }
        } finally {
            setBusy(null);
        }
    };

    const primary = (
        <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={placeBlocker !== null || busy !== null}
            isLoading={busy === "place"}
            onClick={() => void submit("place")}
            data-testid="new-order-place"
        >
            {t("place")}
        </Button>
    );

    return (
        <LeaveGuardBoundary guard={guard}>
            <RecordPage
                archetype="split"
                header={{
                    title: t("title"),
                    back: { href: "/orders", label: t("backToOrders") },
                    subtitle: t("subtitle"),
                    overflow: (
                        <span className="contents md:hidden">
                            <RecordOverflowMenu
                                items={[]}
                                folded={[
                                    {
                                        id: "draft",
                                        label: t("saveDraft"),
                                        disabled: draftBlocker !== null || busy !== null,
                                        onSelect: () => void submit("draft"),
                                    },
                                ]}
                            />
                        </span>
                    ),
                    actions: (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={draftBlocker !== null || busy !== null}
                            isLoading={busy === "draft"}
                            onClick={() => void submit("draft")}
                        >
                            {t("saveDraft")}
                        </Button>
                    ),
                    primaryAction:
                        placeBlocker === null || busy !== null ? (
                            primary
                        ) : (
                            <Tooltip>
                                <TooltipTrigger render={<span className="inline-flex" data-testid="new-order-place-reason" />}>
                                    {primary}
                                </TooltipTrigger>
                                <TooltipContent>{t(`blocked.${placeBlocker}`)}</TooltipContent>
                            </Tooltip>
                        ),
                }}
                lead={
                    <SummaryCard
                        state={state}
                        locale={locale}
                        paymentMethods={paymentMethods}
                        blocker={placeBlocker}
                        onChange={patch}
                    />
                }
                main={
                    <>
                        <CustomerCard state={state} onChange={patch} />
                        <ItemsCard
                            state={state}
                            locale={locale}
                            onChange={patch}
                            setState={setState}
                            onTouched={() => setTouched(true)}
                        />
                        <ShippingCard state={state} locale={locale} onChange={patch} methods={methods.data ?? []} />
                        <RecordCard title={t("notesCard")}>
                            <Field label={t("customerNote")} htmlFor="new-order-customer-note" hint={t("customerNoteHint")}>
                                <Textarea
                                    id="new-order-customer-note"
                                    rows={2}
                                    value={state.customerNote}
                                    onChange={(event) => patch({ customerNote: event.target.value })}
                                />
                            </Field>
                            <Field label={t("internalNote")} htmlFor="new-order-internal-note" hint={t("internalNoteHint")}>
                                <Textarea
                                    id="new-order-internal-note"
                                    rows={2}
                                    value={state.internalNote}
                                    onChange={(event) => patch({ internalNote: event.target.value })}
                                />
                            </Field>
                        </RecordCard>
                    </>
                }
            />
        </LeaveGuardBoundary>
    );
}

interface CustomerHit {
    id: number | string;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
    user: { email: string | null } | null;
}

/**
 * «مشتری»: pick an existing customer (by name, phone or email), or switch to a guest and type their
 * contact. Picking a customer fills the shipping address from their default address.
 */
function CustomerCard({ state, onChange }: { state: NewOrderState; onChange: (next: Partial<NewOrderState>) => void }) {
    const t = useTranslations("Orders.new");
    const locale = useLocale() as Locale;
    const stateRef = useRef(state);
    useEffect(() => {
        stateRef.current = state;
    });

    const search = useCallback(
        async (query: string): Promise<ComboboxOption[]> => {
            const payload = await apiGet<{ data: CustomerHit[] }>("customers", {
                locale,
                query: { q: query.trim() || undefined, limit: 20 },
            });
            return (payload.data ?? []).map((row) => {
                const name = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
                const contact = row.phone ?? row.user?.email ?? "";
                return { id: Number(row.id), label: name || contact || `#${row.id}`, sublabel: name ? contact : undefined };
            });
        },
        [locale],
    );

    /** Loads the picked customer: their contact for the order, their default address for shipping. */
    const adopt = useCallback(
        async (id: number) => {
            try {
                const payload = await apiGet<{ data: Parameters<typeof toAdminCustomer>[0] }>(`customers/${id}`, { locale });
                const customer = toAdminCustomer(payload.data);
                const address = customer.addresses.find((row) => row.isDefault) ?? customer.addresses[0];
                const current = stateRef.current;
                const emptyAddress = current.shipping.address_line_1.trim() === "" && current.shipping.city.trim() === "";
                onChange({
                    contact: {
                        first_name: customer.firstName,
                        last_name: customer.lastName,
                        phone: customer.phone,
                        email: customer.email,
                    },
                    shipping:
                        address !== undefined && emptyAddress
                            ? {
                                  first_name: address.firstName,
                                  last_name: address.lastName,
                                  phone: address.phone,
                                  address_line_1: address.addressLine1,
                                  address_line_2: address.addressLine2 ?? "",
                                  city: address.city,
                                  postcode: address.postcode,
                                  country: address.country || "IR",
                              }
                            : current.shipping,
                });
            } catch {
                /** The pick still stands; the operator types the address. */
            }
        },
        [locale, onChange],
    );

    const preset = useRef(state.customerId);
    useEffect(() => {
        if (preset.current !== null) void adopt(preset.current);
    }, [adopt]);

    const setContact = (key: keyof NewOrderState["contact"], value: string) =>
        onChange({ contact: { ...state.contact, [key]: value } });

    return (
        <RecordCard title={t("customer.title")}>
            {!state.guest && state.customerId !== null && (
                <div className="flex min-w-0 items-center gap-3 rounded-md bg-inset px-3 py-2.5" data-testid="new-order-customer">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-ui">
                        <span className="truncate font-medium text-foreground">
                            {[state.contact.first_name, state.contact.last_name].filter(Boolean).join(" ") ||
                                `#${state.customerId}`}
                        </span>
                        <span className="flex min-w-0 flex-wrap gap-x-2 text-meta text-muted-foreground">
                            {state.contact.phone ? (
                                <bdi dir="ltr" className="tabular-nums">
                                    {formatPhone(state.contact.phone, locale)}
                                </bdi>
                            ) : null}
                            {state.contact.email ? <bdi dir="ltr">{state.contact.email}</bdi> : null}
                        </span>
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                            onChange({ customerId: null, contact: { first_name: "", last_name: "", phone: "", email: "" } })
                        }
                    >
                        {t("customer.change")}
                    </Button>
                </div>
            )}
            {!state.guest && state.customerId === null && (
                <Field label={t("customer.pick")} htmlFor="new-order-customer">
                    <div id="new-order-customer">
                        <MultiCombobox
                            selectedIds={[]}
                            onSelectionChange={() => undefined}
                            onAdd={(option) => {
                                onChange({ customerId: Number(option.id) });
                                void adopt(Number(option.id));
                            }}
                            onSearch={search}
                            hideChips
                            fullWidth
                            labels={{
                                placeholder: t("customer.search"),
                                search: t("customer.search"),
                                empty: t("customer.empty"),
                                remove: t("remove"),
                                clearAll: t("remove"),
                            }}
                        />
                    </div>
                </Field>
            )}
            <SettingRow
                htmlFor="new-order-guest"
                label={t("customer.guest")}
                hint={t("customer.guestHint")}
                control={
                    <Switch
                        id="new-order-guest"
                        checked={state.guest}
                        onCheckedChange={(checked) =>
                            onChange({
                                guest: checked === true,
                                customerId: checked === true ? null : state.customerId,
                                contact: { first_name: "", last_name: "", phone: "", email: "" },
                            })
                        }
                    />
                }
            />
            {state.guest && (
                <FieldGrid>
                    <Field label={t("address.firstName")} htmlFor="new-order-guest-first" required>
                        <Input
                            id="new-order-guest-first"
                            value={state.contact.first_name}
                            onChange={(e) => setContact("first_name", e.target.value)}
                        />
                    </Field>
                    <Field label={t("address.lastName")} htmlFor="new-order-guest-last">
                        <Input
                            id="new-order-guest-last"
                            value={state.contact.last_name}
                            onChange={(e) => setContact("last_name", e.target.value)}
                        />
                    </Field>
                    <Field label={t("address.phone")} htmlFor="new-order-guest-phone" required>
                        <Input
                            id="new-order-guest-phone"
                            type="tel"
                            dir="ltr"
                            className="text-start"
                            value={state.contact.phone}
                            onChange={(e) => setContact("phone", e.target.value)}
                        />
                    </Field>
                    <Field label={t("address.email")} htmlFor="new-order-guest-email">
                        <Input
                            id="new-order-guest-email"
                            type="email"
                            dir="ltr"
                            className="text-start"
                            value={state.contact.email}
                            onChange={(e) => setContact("email", e.target.value)}
                        />
                    </Field>
                </FieldGrid>
            )}
        </RecordCard>
    );
}

/** «اقلام»: search products, then per row the version (for variable products), quantity, price and line total. */
function ItemsCard({
    state,
    locale,
    onChange,
    setState,
    onTouched,
}: {
    state: NewOrderState;
    locale: Locale;
    onChange: (next: Partial<NewOrderState>) => void;
    setState: React.Dispatch<React.SetStateAction<NewOrderState>>;
    onTouched: () => void;
}) {
    const t = useTranslations("Orders.new");
    const hits = useRef(new Map<number, ProductHit>());

    const search = useCallback(
        async (query: string): Promise<ComboboxOption[]> => {
            const payload = await apiGet<{ data: ProductHit[] }>("products", {
                locale,
                query: { q: query, limit: 20, view: "summary" },
            });
            return (payload.data ?? []).map((row) => {
                hits.current.set(Number(row.id), row);
                return {
                    id: Number(row.id),
                    label: row.name ?? `#${row.id}`,
                    sublabel: row.sku ?? undefined,
                    imageUrl: row.featured_image_url,
                };
            });
        },
        [locale],
    );

    const updateLine = (key: string, next: Partial<NewOrderLine>) => {
        onTouched();
        setState((current) => ({
            ...current,
            lines: current.lines.map((line) => (line.key === key ? { ...line, ...next } : line)),
        }));
    };

    return (
        <RecordCard title={t("items")}>
            <div className="flex flex-col gap-1.5">
                <label htmlFor="new-order-product" className="sr-only">
                    {t("addProduct")}
                </label>
                <div id="new-order-product">
                    <MultiCombobox
                        selectedIds={[]}
                        onSelectionChange={() => undefined}
                        onAdd={(option) => {
                            const hit = hits.current.get(Number(option.id));
                            lineSeq += 1;
                            onChange({
                                lines: [
                                    ...state.lines,
                                    {
                                        key: `line-${lineSeq}`,
                                        productId: Number(option.id),
                                        variationId: null,
                                        hasVariations: false,
                                        quantity: 1,
                                        label: option.label,
                                        sku: option.sublabel,
                                        imageUrl: option.imageUrl ?? null,
                                        unitPriceMinor: hit === undefined ? null : (hit.sale_price ?? hit.regular_price),
                                    },
                                ],
                            });
                        }}
                        onSearch={search}
                        hideChips
                        fullWidth
                        labels={{
                            placeholder: t("addProduct"),
                            search: t("addProduct"),
                            empty: t("noProducts"),
                            remove: t("remove"),
                            clearAll: t("remove"),
                        }}
                    />
                </div>
            </div>
            {state.lines.length === 0 ? (
                <p className="text-muted-foreground text-ui">{t("noItems")}</p>
            ) : (
                <ul className="-my-1 flex flex-col divide-y divide-border-subtle">
                    {state.lines.map((line) => (
                        <LineRow
                            key={line.key}
                            line={line}
                            locale={locale}
                            onChange={(next) => updateLine(line.key, next)}
                            onRemove={() => onChange({ lines: state.lines.filter((row) => row.key !== line.key) })}
                        />
                    ))}
                </ul>
            )}
        </RecordCard>
    );
}

/** One line: thumbnail, name (+ the version picker), quantity, unit price and line total. */
function LineRow({
    line,
    locale,
    onChange,
    onRemove,
}: {
    line: NewOrderLine;
    locale: Locale;
    onChange: (next: Partial<NewOrderLine>) => void;
    onRemove: () => void;
}) {
    const t = useTranslations("Orders.new");
    const variations = useProductVariations(line.productId);
    const versions = (variations.data ?? []).filter((row) => row.status !== "archived");
    const attributeIds = useMemo(
        () => [...new Set(versions.flatMap((row) => row.pins.map((pin) => pin.attribute_id)))],
        [versions],
    );
    const termNames = useAttributeTermsMap(attributeIds);
    const hasVariations = versions.length > 0;

    useEffect(() => {
        if (hasVariations !== line.hasVariations) onChange({ hasVariations });
    }, [hasVariations, line.hasVariations, onChange]);

    const versionLabel = (id: number) => {
        const version = versions.find((row) => row.id === id);
        if (version === undefined) return "";
        const names = version.pins.map((pin) => (pin.term_id === null ? null : termNames[pin.term_id])).filter(Boolean);
        return names.length > 0 ? names.join(" / ") : (version.sku ?? `#${version.id}`);
    };

    const lineTotal = line.unitPriceMinor === null ? null : line.unitPriceMinor * Math.max(1, line.quantity);
    const versionId = `new-order-${line.key}-version`;
    const qtyId = `new-order-${line.key}-qty`;

    return (
        <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-inset">
                    {line.imageUrl ? (
                        // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns are configured per deployment
                        <img src={line.imageUrl} alt="" className="size-full object-contain" />
                    ) : null}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <bdi dir="auto" className="line-clamp-2 font-medium text-foreground text-ui">
                        {line.label}
                    </bdi>
                    {line.sku ? (
                        <bdi dir="ltr" className="self-start text-meta text-muted-foreground">
                            {line.sku}
                        </bdi>
                    ) : null}
                    {hasVariations && (
                        <div className="flex flex-col gap-1">
                            <label htmlFor={versionId} className="sr-only">
                                {t("version")}
                            </label>
                            <Select
                                value={line.variationId === null ? "" : String(line.variationId)}
                                onValueChange={(value) => {
                                    const id = Number(value);
                                    const version = versions.find((row) => row.id === id);
                                    onChange({
                                        variationId: Number.isFinite(id) ? id : null,
                                        unitPriceMinor: version
                                            ? (version.salePriceMinor ?? version.regularPriceMinor)
                                            : line.unitPriceMinor,
                                        sku: version?.sku ?? line.sku,
                                    });
                                }}
                            >
                                <SelectTrigger id={versionId} className="h-8 max-w-72" aria-invalid={line.variationId === null}>
                                    <SelectValue placeholder={t("pickVersion")}>
                                        {(value) => (value ? versionLabel(Number(value)) : t("pickVersion"))}
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {versions.map((version) => (
                                        <SelectItem key={version.id} value={String(version.id)}>
                                            {versionLabel(version.id)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </div>
            </div>
            <div className="flex items-center gap-3 ps-13 sm:ps-0">
                <label htmlFor={qtyId} className="sr-only">
                    {t("quantity")}
                </label>
                <NumberField
                    id={qtyId}
                    value={line.quantity}
                    min={1}
                    onValueChange={(next) => onChange({ quantity: Math.max(1, next ?? 1) })}
                    className="w-24 shrink-0"
                />
                <span className="w-32 shrink-0 text-end text-ui tabular-nums">
                    {lineTotal === null ? "—" : formatMoney(lineTotal as MoneyMinor, locale)}
                </span>
                <IconButton type="button" variant="ghost" tone="danger" size="sm" onClick={onRemove} aria-label={t("remove")}>
                    <Trash2 aria-hidden="true" />
                </IconButton>
            </div>
        </li>
    );
}

/** «ارسال»: the shipping address, the method and its cost, and the billing address when it differs. */
function ShippingCard({
    state,
    locale,
    onChange,
    methods,
}: {
    state: NewOrderState;
    locale: Locale;
    onChange: (next: Partial<NewOrderState>) => void;
    methods: AdminShippingMethod[];
}) {
    const t = useTranslations("Orders.new");
    const method = methods.find((row) => row.code === state.shippingMethodCode);
    return (
        <RecordCard title={t("shippingCard")}>
            <AddressFields
                idPrefix="new-order-ship"
                value={state.shipping}
                locale={locale}
                fallback={state.contact}
                onChange={(shipping) => onChange({ shipping })}
            />
            <FieldGrid>
                <Field label={t("shippingMethod")} htmlFor="new-order-method">
                    <Select
                        value={state.shippingMethodCode ?? "__none__"}
                        onValueChange={(value) =>
                            onChange({ shippingMethodCode: value === "__none__" || value === null ? null : String(value) })
                        }
                    >
                        <SelectTrigger id="new-order-method">
                            <SelectValue>
                                {(value) => {
                                    const row = methods.find((m) => m.code === value);
                                    if (row === undefined) return t("noShipping");
                                    return (
                                        <span className="inline-flex items-center gap-2">
                                            <ProviderLogo code={methodLogoCode(row)} size="xs" name={row.title} />
                                            {row.title}
                                        </span>
                                    );
                                }}
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="__none__">{t("noShipping")}</SelectItem>
                            {methods.map((row) => (
                                <SelectItem key={row.code} value={row.code}>
                                    <span className="inline-flex items-center gap-2">
                                        <ProviderLogo code={methodLogoCode(row)} size="xs" name={row.title} />
                                        {row.title}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                <Field
                    label={t("shippingCost")}
                    htmlFor="new-order-shipping-cost"
                    hint={method === undefined ? undefined : t("shippingCostHint")}
                >
                    <MoneyInput
                        id="new-order-shipping-cost"
                        valueMinor={state.shippingTotalMinor}
                        onChangeMinor={(next) => onChange({ shippingTotalMinor: next ?? 0 })}
                        disabled={method === undefined}
                    />
                </Field>
            </FieldGrid>
            <SettingRow
                htmlFor="new-order-billing-differs"
                label={t("billingDiffers")}
                control={
                    <Switch
                        id="new-order-billing-differs"
                        checked={state.billingDiffers}
                        onCheckedChange={(checked) => onChange({ billingDiffers: checked === true })}
                    />
                }
            />
            {state.billingDiffers && (
                <div className="flex flex-col gap-3 rounded-md bg-inset p-3">
                    <span className="font-medium text-foreground text-ui">{t("billing")}</span>
                    <AddressFields
                        idPrefix="new-order-bill"
                        value={state.billing}
                        locale={locale}
                        fallback={state.contact}
                        onChange={(billing) => onChange({ billing })}
                    />
                </div>
            )}
        </RecordCard>
    );
}

/** Labelled address fields; the recipient's name and phone default (as placeholders) to the customer's. */
function AddressFields({
    idPrefix,
    value,
    locale,
    fallback,
    onChange,
}: {
    idPrefix: string;
    value: NewOrderAddress;
    locale: Locale;
    fallback: NewOrderState["contact"];
    onChange: (next: NewOrderAddress) => void;
}) {
    const t = useTranslations("Orders.new.address");
    const set = (key: keyof NewOrderAddress, next: string) => onChange({ ...value, [key]: next });
    const id = (key: string) => `${idPrefix}-${key}`;
    return (
        <FieldGrid>
            <Field label={t("firstName")} htmlFor={id("first")}>
                <Input
                    id={id("first")}
                    value={value.first_name}
                    placeholder={fallback.first_name}
                    onChange={(e) => set("first_name", e.target.value)}
                />
            </Field>
            <Field label={t("lastName")} htmlFor={id("last")}>
                <Input
                    id={id("last")}
                    value={value.last_name}
                    placeholder={fallback.last_name}
                    onChange={(e) => set("last_name", e.target.value)}
                />
            </Field>
            <Field label={t("phone")} htmlFor={id("phone")}>
                <Input
                    id={id("phone")}
                    type="tel"
                    dir="ltr"
                    className="text-start"
                    value={value.phone}
                    placeholder={fallback.phone}
                    onChange={(e) => set("phone", e.target.value)}
                />
            </Field>
            <Field label={t("country")} htmlFor={id("country")}>
                <Select value={value.country} onValueChange={(v) => set("country", typeof v === "string" ? v : "IR")}>
                    <SelectTrigger id={id("country")}>
                        <SelectValue>{(v) => (typeof v === "string" ? formatCountry(v, locale) : null)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {COUNTRY_OPTIONS.map((code) => (
                            <SelectItem key={code} value={code}>
                                {formatCountry(code, locale)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>
            <Field label={t("addressLine1")} htmlFor={id("line1")} span="full" required>
                <Input id={id("line1")} value={value.address_line_1} onChange={(e) => set("address_line_1", e.target.value)} />
            </Field>
            <Field label={t("addressLine2")} htmlFor={id("line2")} span="full">
                <Input id={id("line2")} value={value.address_line_2} onChange={(e) => set("address_line_2", e.target.value)} />
            </Field>
            <Field label={t("city")} htmlFor={id("city")} required>
                <Input id={id("city")} value={value.city} onChange={(e) => set("city", e.target.value)} />
            </Field>
            <Field label={t("postcode")} htmlFor={id("postcode")}>
                <Input
                    id={id("postcode")}
                    dir="ltr"
                    className="text-start"
                    value={value.postcode}
                    onChange={(e) => set("postcode", e.target.value)}
                />
            </Field>
        </FieldGrid>
    );
}

/** The lead «خلاصه»: the live estimate, the payment method, the coupon, and what is still missing. */
function SummaryCard({
    state,
    locale,
    paymentMethods,
    blocker,
    onChange,
}: {
    state: NewOrderState;
    locale: Locale;
    paymentMethods: PaymentMethod[];
    blocker: ReturnType<typeof newOrderBlocker>;
    onChange: (next: Partial<NewOrderState>) => void;
}) {
    const t = useTranslations("Orders.new");
    const estimate = newOrderEstimate(state);
    const money = (minor: number) => formatMoney(minor as MoneyMinor, locale);
    return (
        <RecordCard title={t("summary")}>
            <KeyValueList>
                <KeyValue label={t("subtotal")} value={<span className="tabular-nums">{money(estimate.itemsMinor)}</span>} />
                <KeyValue
                    label={t("shippingLine")}
                    value={
                        <span className="tabular-nums">
                            {state.shippingMethodCode === null ? t("noShipping") : money(estimate.shippingMinor)}
                        </span>
                    }
                />
                <KeyValue
                    label={t("discount")}
                    value={
                        state.couponCode.trim() === "" ? (
                            "—"
                        ) : (
                            <span className="text-muted-foreground">{t("discountOnPlace")}</span>
                        )
                    }
                />
                <KeyValue
                    label={t("total")}
                    value={<span className="font-semibold tabular-nums">{money(estimate.totalMinor)}</span>}
                />
            </KeyValueList>
            <p className="text-meta text-muted-foreground">{t("estimateNote")}</p>
            <Field label={t("payment")} htmlFor="new-order-payment">
                <Select
                    value={state.paymentGatewayId === null ? undefined : String(state.paymentGatewayId)}
                    onValueChange={(value) => onChange({ paymentGatewayId: value ? Number(value) : null })}
                >
                    <SelectTrigger id="new-order-payment">
                        <SelectValue placeholder={t("payment")}>
                            {(value) => {
                                const method = paymentMethods.find((m) => String(m.id) === value);
                                if (method === undefined) return t("payment");
                                return (
                                    <span className="inline-flex items-center gap-2">
                                        <ProviderLogo code={method.code} size="xs" name={method.title} />
                                        {method.title}
                                    </span>
                                );
                            }}
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {paymentMethods.map((method) => (
                            <SelectItem key={method.id} value={String(method.id)}>
                                <span className="inline-flex items-center gap-2">
                                    <ProviderLogo code={method.code} size="xs" name={method.title} />
                                    {method.title}
                                </span>
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>
            <Field label={t("coupon")} htmlFor="new-order-coupon">
                <Input
                    id="new-order-coupon"
                    dir="ltr"
                    className="text-start uppercase"
                    value={state.couponCode}
                    onChange={(event) => onChange({ couponCode: event.target.value })}
                />
            </Field>
            {blocker !== null && (
                <p className="text-meta text-muted-foreground" data-testid="new-order-blocker">
                    {t(`blocked.${blocker}`)}
                </p>
            )}
        </RecordCard>
    );
}
