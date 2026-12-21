"use client";

import { INVOICE_LIMITS } from "@raayti/invoicing";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Disclosure } from "#/components/record/disclosure";
import { Field } from "#/components/record/field";
import { RecordCard } from "#/components/record/record-card";
import { SettingRow } from "#/components/record/setting-row";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { formatNumber } from "#/lib/format";

import { InvoiceTotals } from "../shared/invoice-totals";

import { DiscountInput } from "./percent-or-amount";
import { VALIDITY_PRESETS } from "./sales-invoice-form";
import type { InvoiceEditor } from "./use-invoice-editor";

/** «۴۸ ساعت», «یک هفته». */
export function useValidityLabel(): (hours: number) => string {
    const t = useTranslations("SalesInvoices.validity");
    const locale = useLocale() as Locale;
    return (hours) => (hours === 168 ? t("week") : t("hours", { count: formatNumber(hours, locale) }));
}

/** «مهلت پرداخت»: the presets, or any number of hours up to thirty days. */
export function ValidityField({ id, value, onChange }: { id: string; value: number; onChange: (hours: number) => void }) {
    const t = useTranslations("SalesInvoices.validity");
    const label = useValidityLabel();
    const [custom, setCustom] = useState(!(VALIDITY_PRESETS as readonly number[]).includes(value));
    const text = (key: unknown) => (key === "custom" ? t("custom") : label(Number(key)));
    return (
        <div className="flex items-center gap-2">
            <Select
                value={custom ? "custom" : String(value)}
                onValueChange={(next) => {
                    setCustom(next === "custom");
                    if (next !== "custom") onChange(Number(next));
                }}
            >
                <SelectTrigger id={id} className="flex-1">
                    <SelectValue>{text}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {[...VALIDITY_PRESETS.map(String), "custom"].map((key) => (
                        <SelectItem key={key} value={key}>
                            {text(key)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {custom ? (
                <>
                    <label htmlFor={`${id}-hours`} className="sr-only">
                        {t("customHours")}
                    </label>
                    <NumberField
                        id={`${id}-hours`}
                        className="w-28"
                        hideSteppers
                        suffix={t("unit")}
                        min={INVOICE_LIMITS.validityHours.min}
                        max={INVOICE_LIMITS.validityHours.max}
                        value={value}
                        onValueChange={(next) => onChange(Math.max(1, Math.round(next ?? 1)))}
                    />
                </>
            ) : null}
        </div>
    );
}

/** «سند»: proforma or invoice, how long it stays payable, and tax. */
export function InvoiceDocumentCard({ editor }: { editor: InvoiceEditor }) {
    const t = useTranslations("SalesInvoices.document");
    const kindT = useTranslations("SalesInvoices.kind");
    const { form, patch } = editor;
    return (
        <RecordCard title={t("title")}>
            <SegmentedControl
                size="md"
                className="self-start"
                aria-label={t("kind")}
                value={form.kind}
                onValueChange={(kind) => patch({ kind })}
            >
                <SegmentedControlItem value="proforma">{kindT("proforma")}</SegmentedControlItem>
                <SegmentedControlItem value="invoice">{kindT("invoice")}</SegmentedControlItem>
            </SegmentedControl>
            <Field label={t("validity")} htmlFor="invoice-validity" hint={t("validityHint")}>
                <ValidityField
                    id="invoice-validity"
                    value={form.validityHours}
                    onChange={(validityHours) => patch({ validityHours })}
                />
            </Field>
            <SettingRow
                htmlFor="invoice-tax"
                label={t("tax")}
                control={
                    <Switch
                        id="invoice-tax"
                        checked={form.taxEnabled}
                        onCheckedChange={(checked) => patch({ taxEnabled: checked === true })}
                    />
                }
            />
            <Disclosure label={t("more")}>
                <div className="flex flex-col gap-3">
                    <SettingRow
                        htmlFor="invoice-tax-included"
                        label={t("taxIncluded")}
                        hint={t("taxIncludedHint")}
                        control={
                            <Switch
                                id="invoice-tax-included"
                                checked={form.pricesIncludeTax}
                                disabled={!form.taxEnabled}
                                onCheckedChange={(checked) => patch({ pricesIncludeTax: checked === true })}
                            />
                        }
                    />
                    <SettingRow
                        htmlFor="invoice-reminder"
                        label={t("reminder")}
                        hint={t("reminderHint")}
                        control={
                            <Switch
                                id="invoice-reminder"
                                checked={form.reminderEnabled}
                                onCheckedChange={(checked) => patch({ reminderEnabled: checked === true })}
                            />
                        }
                    />
                </div>
            </Disclosure>
        </RecordCard>
    );
}

/** «جمع»: live, from the same math the API stores; the document discount sits right above it. */
export function InvoiceTotalsCard({ editor }: { editor: InvoiceEditor }) {
    const t = useTranslations("SalesInvoices.totals");
    const issuesT = useTranslations("SalesInvoices.issues");
    const { form, patch, totals } = editor;
    const { computation } = totals;
    const issue = totals.issues.find((row) => row.line === undefined);
    return (
        <RecordCard title={t("title")}>
            <Field
                label={t("documentDiscount")}
                htmlFor="invoice-discount"
                error={issue?.field === "discount" ? issuesT(issue.code) : undefined}
            >
                <DiscountInput
                    id="invoice-discount"
                    value={form.discount}
                    onChange={(discount) => patch({ discount })}
                    invalid={issue?.field === "discount"}
                />
            </Field>
            {computation === null ? (
                <p className="text-meta text-muted-foreground">{t("unavailable")}</p>
            ) : (
                <InvoiceTotals
                    totals={computation}
                    taxEnabled={form.taxEnabled}
                    pricesIncludeTax={form.pricesIncludeTax}
                    hasShipping={form.shipping.mode !== "none"}
                />
            )}
        </RecordCard>
    );
}

/** «یادداشت‌ها»: one printed for the customer, one only the team sees. */
export function InvoiceNotesCard({ editor }: { editor: InvoiceEditor }) {
    const t = useTranslations("SalesInvoices.notes");
    const { form, patch } = editor;
    return (
        <RecordCard title={t("title")}>
            <Field label={t("customer")} htmlFor="invoice-note-customer" hint={t("customerHint")}>
                <Textarea
                    id="invoice-note-customer"
                    rows={2}
                    maxLength={INVOICE_LIMITS.notesCustomer.max}
                    value={form.notesCustomer}
                    onChange={(event) => patch({ notesCustomer: event.target.value })}
                />
            </Field>
            <Field label={t("internal")} htmlFor="invoice-note-internal" hint={t("internalHint")}>
                <Textarea
                    id="invoice-note-internal"
                    rows={2}
                    maxLength={INVOICE_LIMITS.notesInternal.max}
                    value={form.notesInternal}
                    onChange={(event) => patch({ notesInternal: event.target.value })}
                />
            </Field>
        </RecordCard>
    );
}
