"use client";

import { toEnglishDigits, toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { normalizeIranianMobile } from "@raayti/shared/phone";
import { useLocale, useTranslations } from "next-intl";
import { type HTMLAttributes, useCallback, useEffect, useRef, useState } from "react";

import { Field, FieldGrid, fieldDescribedBy } from "#/components/record/field";
import { RecordCard } from "#/components/record/record-card";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Switch } from "#/components/ui/switch";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import { useSalesInvoiceCustomerMatch } from "#/lib/queries/sales-invoices";
import { CustomerChip, CustomerSearch, fetchCustomer } from "#/views/orders/shared/customer-search";

import { adoptCustomer, type BuyerField, buyerErrors, type InvoiceFormBuyer } from "./sales-invoice-form";
import type { InvoiceEditor } from "./use-invoice-editor";

const PHONE_ID = "invoice-phone";
const MATCH_DELAY_MS = 300;

/** What the phone field keeps while typing: Latin digits, no spaces, and `09…` as soon as a mobile is complete. */
export function normalizePhoneInput(raw: string): string {
    const typed = toEnglishDigits(raw).replace(/[^\d+]/g, "");
    return normalizeIranianMobile(typed) ?? typed;
}

/** The complete mobile in `value`, settled for a moment, or `null` while it is being typed. */
function useSettledPhone(value: string): string | null {
    const phone = normalizeIranianMobile(value);
    const [settled, setSettled] = useState(phone);
    useEffect(() => {
        const timer = setTimeout(() => setSettled(phone), MATCH_DELAY_MS);
        return () => clearTimeout(timer);
    }, [phone]);
    return settled === phone ? settled : null;
}

/** «مشتری»: the mobile first; it finds the customer, or the name typed here makes one on save (§6.3). */
export function InvoiceCustomerCard({ editor, focusPhone }: { editor: InvoiceEditor; focusPhone: boolean }) {
    const t = useTranslations("SalesInvoices.customer");
    const locale = useLocale() as Locale;
    const { form, patch, setForm } = editor;
    const { buyer } = form;
    const [searching, setSearching] = useState(false);
    const phoneRef = useRef<HTMLInputElement>(null);

    const phone = useSettledPhone(buyer.phone);
    const match = useSalesInvoiceCustomerMatch(phone);
    const found = phone === null ? null : (match.data ?? null);
    /** The name a customer filled in, so changing the number does not leave it on someone else's document. */
    const filledName = useRef<string | null>(null);

    /** The latest customer being read; a changed number or another pick makes an older answer void. */
    const adoption = useRef(0);

    const adopt = useCallback(
        async (id: number) => {
            adoption.current += 1;
            const token = adoption.current;
            try {
                const customer = await fetchCustomer(id, locale);
                if (token !== adoption.current) return;
                setForm((current) => {
                    const next = adoptCustomer(current, customer);
                    if (next.buyer.first_name !== current.buyer.first_name || next.buyer.last_name !== current.buyer.last_name) {
                        filledName.current = `${next.buyer.first_name} ${next.buyer.last_name}`;
                    }
                    return next;
                });
            } catch {
                if (token !== adoption.current) return;
                setForm((current) => ({ ...current, customerId: id, customerTouched: true }));
            }
        },
        [locale, setForm],
    );

    /**
     * Only a number typed here adopts its customer. A stored document with a phone and no customer (an AI
     * app's draft) shows the match and stays unchanged: its save finds the customer by phone anyway.
     */
    const foundId = found?.id ?? null;
    const adoptable = form.customerId === null && form.customerTouched;
    useEffect(() => {
        if (foundId !== null && adoptable) void adopt(foundId);
    }, [foundId, adoptable, adopt]);

    const setBuyer = (next: Partial<InvoiceFormBuyer>) => patch({ buyer: { ...buyer, ...next } });
    const setPhone = (raw: string) => {
        const next = normalizePhoneInput(raw);
        if (next === buyer.phone) return;
        adoption.current += 1;
        const wasFilled = filledName.current === `${buyer.first_name} ${buyer.last_name}`;
        if (wasFilled) filledName.current = null;
        patch({
            customerId: null,
            customerTouched: true,
            buyer: { ...buyer, phone: next, ...(wasFilled ? { first_name: "", last_name: "" } : {}) },
        });
    };
    const clearCustomer = () => {
        adoption.current += 1;
        filledName.current = null;
        patch({ customerId: null, customerTouched: true, buyer: { ...buyer, phone: "", first_name: "", last_name: "" } });
        requestAnimationFrame(() => phoneRef.current?.focus());
    };

    const typedName = `${buyer.first_name} ${buyer.last_name}`.trim();
    const customer = found ?? (form.customerId === null ? null : { id: form.customerId, name: typedName });
    const customerName = (customer?.name ?? "").trim() || typedName;
    /** The document's own name stays editable while the match is only shown, not adopted. */
    const onlyShown = found !== null && form.customerId === null && !form.customerTouched;
    const showNames = customer === null || onlyShown || (found !== null && (found.name ?? "").trim() === "");
    const errors = buyerErrors(buyer);
    const errorOf = (field: BuyerField) => (errors.includes(field) ? t(`errors.${field}`) : undefined);
    /** A half-typed number is not an error yet. */
    const [phoneLeft, setPhoneLeft] = useState(false);
    const phoneError = phoneLeft ? errorOf("phone") : undefined;

    const text = (key: keyof InvoiceFormBuyer, label: string, options: TextOptions = {}) => {
        const id = `invoice-buyer-${key}`;
        const error = options.error;
        return (
            <Field label={label} htmlFor={id} error={error} span={options.span}>
                <Input
                    id={id}
                    value={options.digits && locale === "fa" ? toPersianDigits(buyer[key]) : buyer[key]}
                    maxLength={options.maxLength}
                    inputMode={options.digits ? "numeric" : undefined}
                    dir={options.digits ? "ltr" : undefined}
                    className={options.digits ? "text-start" : undefined}
                    aria-invalid={error !== undefined}
                    aria-describedby={fieldDescribedBy(id, { error })}
                    onChange={(event) =>
                        setBuyer({ [key]: options.digits ? toEnglishDigits(event.target.value) : event.target.value })
                    }
                />
            </Field>
        );
    };

    return (
        <RecordCard title={t("title")}>
            {searching ? (
                <Field
                    label={t("search")}
                    htmlFor="invoice-customer-search"
                    labelEnd={
                        <Button type="button" variant="link" size="sm" onClick={() => setSearching(false)}>
                            {t("byPhone")}
                        </Button>
                    }
                >
                    <div id="invoice-customer-search">
                        <CustomerSearch
                            onPick={(id) => {
                                setSearching(false);
                                patch({ buyer: { ...buyer, phone: "", first_name: "", last_name: "" } });
                                void adopt(id);
                            }}
                        />
                    </div>
                </Field>
            ) : (
                <Field
                    label={t("phone")}
                    htmlFor={PHONE_ID}
                    error={phoneError}
                    hint={customer === null && phone !== null && match.isSuccess ? t("newCustomer") : undefined}
                    labelEnd={
                        <Button type="button" variant="link" size="sm" onClick={() => setSearching(true)}>
                            {t("search")}
                        </Button>
                    }
                >
                    <Input
                        ref={phoneRef}
                        id={PHONE_ID}
                        type="tel"
                        inputMode="tel"
                        dir="ltr"
                        className="text-start tabular-nums"
                        autoComplete="off"
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the page is opened with a customer on the line; their number is typed first
                        autoFocus={focusPhone}
                        value={locale === "fa" ? toPersianDigits(buyer.phone) : buyer.phone}
                        placeholder={locale === "fa" ? "۰۹۱۲۳۴۵۶۷۸۹" : "09123456789"}
                        aria-invalid={phoneError !== undefined}
                        aria-describedby={fieldDescribedBy(PHONE_ID, { error: phoneError })}
                        onChange={(event) => setPhone(event.target.value)}
                        onBlur={() => setPhoneLeft(true)}
                        onFocus={() => setPhoneLeft(false)}
                    />
                </Field>
            )}
            {customer !== null && (
                <CustomerChip
                    data-testid="invoice-customer"
                    name={customerName || t("unnamed")}
                    changeLabel={t("change")}
                    onChange={clearCustomer}
                >
                    {found === null ? null : (
                        <>
                            <span>{t("orders", { count: formatNumber(found.orders_count, locale), n: found.orders_count })}</span>
                            {found.last_order_at === null ? null : (
                                <span>· {t("lastOrder", { when: formatRelativeTime(found.last_order_at, locale) })}</span>
                            )}
                        </>
                    )}
                </CustomerChip>
            )}
            {showNames && (
                <FieldGrid>
                    {text("first_name", t("firstName"), { maxLength: 80 })}
                    {text("last_name", t("lastName"), { maxLength: 80 })}
                </FieldGrid>
            )}
            <SettingRow
                htmlFor="invoice-buyer-company"
                label={t("company")}
                hint={t("companyHint")}
                control={
                    <Switch
                        id="invoice-buyer-company"
                        checked={buyer.kind === "company"}
                        onCheckedChange={(checked) => setBuyer({ kind: checked === true ? "company" : "person" })}
                    />
                }
            />
            {buyer.kind === "company" ? (
                <FieldGrid>
                    {text("company_name", t("companyName"), { maxLength: 200, span: "full" })}
                    {text("company_national_id", t("companyNationalId"), {
                        digits: true,
                        maxLength: 11,
                        error: errorOf("company_national_id"),
                    })}
                    {text("economic_code", t("economicCode"), { digits: true, maxLength: 14, error: errorOf("economic_code") })}
                    {text("registration_number", t("registrationNumber"), { digits: true, maxLength: 20 })}
                    {text("postal_code", t("postalCode"), { digits: true, maxLength: 10, error: errorOf("postal_code") })}
                </FieldGrid>
            ) : (
                <FieldGrid>
                    {text("national_code", t("nationalCode"), { digits: true, maxLength: 10, error: errorOf("national_code") })}
                </FieldGrid>
            )}
        </RecordCard>
    );
}

interface TextOptions extends Pick<HTMLAttributes<HTMLElement>, "className"> {
    digits?: boolean;
    maxLength?: number;
    error?: string;
    span?: "full";
}
