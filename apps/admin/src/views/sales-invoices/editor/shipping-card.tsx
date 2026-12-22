"use client";

import { wholeTomanPrice } from "@raayti/invoicing";
import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef } from "react";

import { Field, FieldGrid } from "#/components/record/field";
import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { MoneyInput } from "#/components/ui/money-input";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { formatMoney } from "#/lib/format";
import { useGeneralSettings } from "#/lib/queries/general-settings";
import {
    type AdminShippingZone,
    type AdminShippingZoneMethod,
    useShippingMethods,
    useShippingZones,
    useZoneMethods,
} from "#/lib/queries/shipping";
import type { AdminCustomerAddress } from "#/lib/types";
import { AddressFields } from "#/views/orders/shared/address-fields";
import { fetchCustomer } from "#/views/orders/shared/customer-search";
import { methodLogoCode } from "#/views/store-config/shipping/method-delivery";

import { addressFromCustomer, EMPTY_INVOICE_ADDRESS, type InvoiceFormState, provinceOf } from "./sales-invoice-form";
import type { InvoiceEditor } from "./use-invoice-editor";

/** The zone that prices a province: the one naming it, else the shop's «everywhere else» zone. */
export function zoneForProvince(zones: readonly AdminShippingZone[], provinceCode: string | null): AdminShippingZone | null {
    if (provinceCode === null) return null;
    const own = zones.find((zone) =>
        zone.locations.some((location) => location.type === "state" && location.code === provinceCode),
    );
    return own ?? zones.find((zone) => zone.is_fallback) ?? null;
}

/** A zone's flat rate for a method in whole Toman, when it has one; free and conditional methods answer `null`. */
export function zoneRate(rows: readonly AdminShippingZoneMethod[] | undefined, code: string | null): number | null {
    const row = rows?.find((entry) => entry.method_code === code && entry.enabled);
    const cost = row?.settings.cost;
    return typeof cost === "number" ? wholeTomanPrice(cost) : null;
}

/** «ارسال»: how it gets there, what it costs, and the address or who will type it (§6.3). */
export function InvoiceShippingCard({ editor }: { editor: InvoiceEditor }) {
    const t = useTranslations("SalesInvoices.shipping");
    const locale = useLocale() as Locale;
    const { form, patch } = editor;
    const { shipping, address } = form;
    const active = shipping.mode !== "none";

    const { data: general } = useGeneralSettings();
    const provinces = useMemo(() => general?.options.provinces ?? [], [general]);
    const provinceNames = useMemo(() => provinces.map((province) => province.name.fa), [provinces]);

    const { data: methods = [] } = useShippingMethods();
    const { data: zones = [] } = useShippingZones();
    const provinceCode = provinceOf(provinces, address)?.code ?? null;
    const zone = form.addressMode === "entered" ? zoneForProvince(zones, provinceCode) : null;
    const { data: zoneMethods } = useZoneMethods(shipping.mode === "method" && zone !== null ? zone.id : null);
    const rate = zoneRate(zoneMethods, shipping.methodCode);

    const setShipping = (next: Partial<InvoiceFormState["shipping"]>) => patch({ shipping: { ...shipping, ...next } });
    /** The member just picked a method or a province: the shop's rate for it, once known, fills the cost. */
    const wantsRate = useRef(false);
    const { setForm } = editor;
    useEffect(() => {
        if (!wantsRate.current || rate === null) return;
        wantsRate.current = false;
        setForm((current) => ({ ...current, shipping: { ...current.shipping, amount: rate } }));
    }, [rate, shipping.methodCode, provinceCode, setForm]);

    const setMode = (mode: InvoiceFormState["shipping"]["mode"]) => {
        if (mode === "method" && shipping.methodCode === null && methods[0] !== undefined) {
            wantsRate.current = true;
            setShipping({ mode, methodCode: methods[0].code, title: methods[0].title });
        } else if (mode === "amount") {
            setShipping({ mode, methodCode: null, title: "" });
        } else {
            setShipping({ mode });
        }
    };

    return (
        <RecordCard title={t("title")}>
            <SegmentedControl
                size="md"
                className="max-w-full self-start overflow-x-auto"
                aria-label={t("title")}
                value={shipping.mode}
                onValueChange={setMode}
            >
                <SegmentedControlItem value="none">{t("none")}</SegmentedControlItem>
                <SegmentedControlItem value="amount">{t("amount")}</SegmentedControlItem>
                <SegmentedControlItem value="method" disabledReason={methods.length === 0 ? t("noMethods") : undefined}>
                    {t("method")}
                </SegmentedControlItem>
            </SegmentedControl>

            {active ? (
                <>
                    <FieldGrid>
                        {shipping.mode === "method" ? (
                            <Field label={t("methodLabel")} htmlFor="invoice-shipping-method">
                                <Select
                                    value={shipping.methodCode}
                                    onValueChange={(value) => {
                                        const row = methods.find((method) => method.code === value);
                                        if (row === undefined) return;
                                        wantsRate.current = true;
                                        setShipping({ methodCode: row.code, title: row.title });
                                    }}
                                >
                                    <SelectTrigger id="invoice-shipping-method">
                                        <SelectValue>
                                            {(value) => {
                                                const row = methods.find((method) => method.code === value);
                                                return row === undefined ? shipping.title : <MethodName method={row} />;
                                            }}
                                        </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {methods.map((method) => (
                                            <SelectItem key={method.code} value={method.code}>
                                                <MethodName method={method} />
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </Field>
                        ) : null}
                        <Field
                            label={t("cost")}
                            htmlFor="invoice-shipping-amount"
                            hint={
                                rate !== null && rate !== shipping.amount ? (
                                    <span className="inline-flex items-center gap-1">
                                        {t("rate", { amount: formatMoney(rate, locale) })}
                                        <Button
                                            type="button"
                                            variant="link"
                                            size="sm"
                                            onClick={() => setShipping({ amount: rate })}
                                        >
                                            {t("useRate")}
                                        </Button>
                                    </span>
                                ) : undefined
                            }
                        >
                            <MoneyInput
                                id="invoice-shipping-amount"
                                valueMinor={shipping.amount}
                                onChangeMinor={(next) => {
                                    wantsRate.current = false;
                                    setShipping({ amount: next ?? 0 });
                                }}
                            />
                        </Field>
                    </FieldGrid>

                    <div className="flex flex-col gap-1.5">
                        <span id="invoice-address-label" className="font-medium text-foreground text-ui">
                            {t("address")}
                        </span>
                        <SegmentedControl
                            size="md"
                            className="self-start"
                            aria-labelledby="invoice-address-label"
                            value={form.addressMode}
                            onValueChange={(addressMode) => patch({ addressMode })}
                        >
                            <SegmentedControlItem value="customer">{t("addressByCustomer")}</SegmentedControlItem>
                            <SegmentedControlItem value="entered">{t("addressEntered")}</SegmentedControlItem>
                        </SegmentedControl>
                        {form.addressMode === "customer" ? (
                            <p className="text-meta text-muted-foreground">{t("addressByCustomerHint")}</p>
                        ) : null}
                    </div>

                    {form.addressMode === "entered" ? (
                        <>
                            {form.customerId === null ? null : (
                                <SavedAddresses
                                    customerId={form.customerId}
                                    onPick={(row) =>
                                        patch({
                                            address:
                                                row === null ? { ...EMPTY_INVOICE_ADDRESS } : addressFromCustomer(row, provinces),
                                            addressEdited: true,
                                        })
                                    }
                                />
                            )}
                            <AddressFields
                                idPrefix="invoice-address"
                                value={address}
                                locale={locale}
                                fallback={form.buyer}
                                provinces={provinceNames}
                                cityRequired={false}
                                onChange={(next) => {
                                    const moved = next.province !== address.province;
                                    if (moved) wantsRate.current = true;
                                    const picked = provinces.find((province) => province.name.fa === next.province);
                                    patch({
                                        address: moved ? { ...next, region_id: picked?.id ?? null } : next,
                                        addressEdited: true,
                                    });
                                }}
                            />
                        </>
                    ) : null}
                </>
            ) : (
                <p className="text-meta text-muted-foreground">{t("noneHint")}</p>
            )}
        </RecordCard>
    );
}

function MethodName({ method }: { method: Parameters<typeof methodLogoCode>[0] & { title: string } }) {
    return (
        <span className="inline-flex items-center gap-2">
            <ProviderLogo code={methodLogoCode(method)} size="xs" name={method.title} />
            {method.title}
        </span>
    );
}

/** The customer's address book: a pick fills the fields below, «نشانی جدید» empties them. */
function SavedAddresses({ customerId, onPick }: { customerId: number; onPick: (row: AdminCustomerAddress | null) => void }) {
    const t = useTranslations("SalesInvoices.shipping");
    const locale = useLocale() as Locale;
    const { data: rows = [] } = useQuery({
        queryKey: ["admin", "sales-invoices", "customer-addresses", customerId, { locale }],
        queryFn: async () => (await fetchCustomer(customerId, locale)).addresses,
        staleTime: 60_000,
    });
    if (rows.length === 0) return null;
    const label = (row: AdminCustomerAddress) => [row.label, row.city, row.addressLine1].filter(Boolean).join("، ");
    return (
        <Field label={t("saved")} htmlFor="invoice-saved-address">
            <Select
                value={null as string | null}
                onValueChange={(value) => onPick(rows.find((row) => String(row.id) === value) ?? null)}
            >
                <SelectTrigger id="invoice-saved-address">
                    <SelectValue>{() => t("pickSaved")}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {rows.map((row) => (
                        <SelectItem key={row.id} value={String(row.id)}>
                            <span className="line-clamp-1">{label(row)}</span>
                        </SelectItem>
                    ))}
                    <SelectItem value="new">{t("newAddress")}</SelectItem>
                </SelectContent>
            </Select>
        </Field>
    );
}
