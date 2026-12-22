"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useMemo, useState } from "react";

import { MediaFieldPreview } from "#/components/media-picker";
import { Field, FieldGrid } from "#/components/record/field";
import { RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { QueryErrorState } from "#/components/shared/query-error-state";
import { Input } from "#/components/ui/input";
import { NumberField } from "#/components/ui/number-field";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    SALES_INVOICE_PDF_TEMPLATES,
    type SalesInvoicePdfTemplate,
    type SalesInvoiceSettings,
    useSalesInvoiceSettings,
    useUpdateSalesInvoiceSettings,
} from "#/lib/queries/sales-invoices";
import { useRefusal } from "#/lib/shop/shop-context";
import { ValidityField } from "#/views/sales-invoices/editor/side-cards";
import { TemplateThumb } from "#/views/sales-invoices/shared/template-thumb";

import { useSettingsSave } from "../settings-save";

import { changedCount, type SellerField, toForm, toUpdate } from "./schema";

/** Settings → «فاکتورها» (`docs/invoices.md` §6.6): new documents' defaults and the printed seller block. */
export function InvoiceSettings() {
    const { data, isPending, refetch } = useSalesInvoiceSettings();
    if (isPending) {
        return (
            <div className="flex flex-col gap-5">
                <Skeleton className="h-72 w-full rounded-lg" />
                <Skeleton className="h-80 w-full rounded-lg" />
            </div>
        );
    }
    if (data === undefined) return <QueryErrorState onRetry={() => void refetch()} />;
    return <InvoiceSettingsForm data={data} />;
}

const FORM_ID = "settings-invoices-form";
/** Codes and numbers read left to right inside the Persian form. */
const LTR: ReadonlySet<SellerField> = new Set(["phone", "national_id", "economic_code", "registration_number", "postal_code"]);
const MAX_LENGTH: Record<SellerField, number> = {
    name: 200,
    phone: 20,
    national_id: 32,
    economic_code: 32,
    registration_number: 20,
    postal_code: 32,
    address: 500,
    footer_note: 1000,
};

function InvoiceSettingsForm({ data }: { data: SalesInvoiceSettings }) {
    const t = useTranslations("SalesInvoices.settings");
    const exportT = useTranslations("SalesInvoices.export");
    const rolesT = useTranslations("Roles");
    const refusal = useRefusal("settings.manage");
    const locked = refusal !== null;
    const update = useUpdateSalesInvoiceSettings();
    const saved = useMemo(() => toForm(data), [data]);
    const [form, setForm] = useState(saved);
    const count = changedCount(form, saved);

    const patch = (next: Partial<typeof form>) => setForm((current) => ({ ...current, ...next }));
    const setSeller = (field: SellerField, value: string) =>
        setForm((current) => ({ ...current, seller: { ...current.seller, [field]: value } }));

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (locked || count === 0 || update.isPending) return;
        update.mutate(toUpdate(form), {
            onSuccess: (response) => {
                setForm(toForm(response.data));
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            },
            onError: (error) =>
                toast.add({
                    title: t("saveError"),
                    description: proxyErrorMessage(error) ?? undefined,
                    timeout: 6000,
                    data: { tone: "error" },
                }),
        });
    };

    useSettingsSave({
        formId: FORM_ID,
        dirty: count > 0,
        dirtyCount: count,
        canSave: !locked && count > 0 && !update.isPending,
        isSaving: update.isPending,
        onDiscard: () => setForm(saved),
    });

    const text = (field: SellerField) => (
        <Field label={t(`seller.${field}`)} htmlFor={`invoice-seller-${field}`}>
            <Input
                id={`invoice-seller-${field}`}
                dir={LTR.has(field) ? "ltr" : undefined}
                className={LTR.has(field) ? "text-start tabular-nums" : undefined}
                maxLength={MAX_LENGTH[field]}
                value={form.seller[field]}
                onChange={(event) => setSeller(field, event.target.value)}
            />
        </Field>
    );
    const toggle = (key: "tax_enabled" | "prices_include_tax" | "reminder_enabled" | "show_logo", hint?: string) => (
        <SettingRow
            htmlFor={`invoice-setting-${key}`}
            label={t(key)}
            hint={hint}
            control={
                <Switch
                    id={`invoice-setting-${key}`}
                    checked={form[key]}
                    disabled={locked}
                    onCheckedChange={(checked) => patch({ [key]: checked === true })}
                />
            }
        />
    );

    return (
        <form id={FORM_ID} onSubmit={submit}>
            {/** A disabled fieldset turns every native control off for a member who may only read this page. */}
            <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
                {locked ? <RecordBanner tone="neutral">{rolesT("requires", { role: rolesT(refusal) })}</RecordBanner> : null}
                <RecordCard title={t("defaults")} description={t("defaultsHint")}>
                    <FieldGrid>
                        <Field label={t("validity")} htmlFor="invoice-setting-validity">
                            <ValidityField
                                id="invoice-setting-validity"
                                value={form.validity_hours}
                                onChange={(validity_hours) => patch({ validity_hours })}
                            />
                        </Field>
                        <Field label={t("taxRate")} htmlFor="invoice-setting-rate">
                            <NumberField
                                id="invoice-setting-rate"
                                min={0}
                                max={100}
                                step={0.5}
                                suffix={t("percent")}
                                disabled={locked}
                                value={form.tax_rate_bp / 100}
                                onValueChange={(next) => patch({ tax_rate_bp: Math.round((next ?? 0) * 100) })}
                            />
                        </Field>
                    </FieldGrid>
                    <SettingRowGroup>
                        {toggle("tax_enabled")}
                        {toggle("prices_include_tax", t("pricesIncludeTaxHint"))}
                        {toggle("reminder_enabled", t("reminderHint"))}
                    </SettingRowGroup>
                </RecordCard>
                <RecordCard title={t("pdfTitle")} description={t("pdfHint")}>
                    <RadioGroup
                        aria-label={t("pdfTitle")}
                        value={form.pdf_template}
                        disabled={locked}
                        onValueChange={(next) => patch({ pdf_template: next as SalesInvoicePdfTemplate })}
                        className="grid-cols-1 gap-2.5 sm:grid-cols-2"
                    >
                        {SALES_INVOICE_PDF_TEMPLATES.map((key) => (
                            <RadioCard key={key} value={key} className="items-center gap-3 p-2.5">
                                <span className="w-24 shrink-0">
                                    <TemplateThumb template={key} />
                                </span>
                                <span className="flex min-w-0 flex-col gap-0.5">
                                    <span className="font-medium text-foreground text-ui">
                                        {exportT(`templates.${key}.name`)}
                                    </span>
                                    <span className="text-meta text-muted-foreground">{exportT(`templates.${key}.hint`)}</span>
                                </span>
                            </RadioCard>
                        ))}
                    </RadioGroup>
                </RecordCard>
                <RecordCard title={t("sellerTitle")} description={t("sellerHint")}>
                    <FieldGrid>
                        {text("name")}
                        {text("phone")}
                        {text("national_id")}
                        {text("economic_code")}
                        {text("registration_number")}
                        {text("postal_code")}
                    </FieldGrid>
                    {text("address")}
                    {toggle("show_logo")}
                </RecordCard>
                <RecordCard title={t("stampTitle")} description={t("stampHint")}>
                    <FieldGrid>
                        <MediaFieldPreview
                            label={t("stamp")}
                            value={form.stamp}
                            disabled={locked}
                            onChange={(stamp) => patch({ stamp })}
                        />
                        <MediaFieldPreview
                            label={t("signature")}
                            value={form.signature}
                            disabled={locked}
                            onChange={(signature) => patch({ signature })}
                        />
                    </FieldGrid>
                </RecordCard>
                <RecordCard title={t("footerTitle")} description={t("footerHint")}>
                    <Textarea
                        rows={4}
                        aria-label={t("footerTitle")}
                        maxLength={MAX_LENGTH.footer_note}
                        value={form.seller.footer_note}
                        onChange={(event) => setSeller("footer_note", event.target.value)}
                    />
                </RecordCard>
            </fieldset>
        </form>
    );
}
