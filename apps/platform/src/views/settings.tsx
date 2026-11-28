"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { Reveal } from "#/components/Reveal";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { Plus, TriangleAlert, X } from "#/icons";
import { fieldErrors } from "#/lib/errors";
import { formatGrouped } from "#/lib/format";
import { type BillingSettingsInput, useBillingSettings, useUpdateBillingSettings } from "#/lib/queries";
import type { BillingSettings } from "#/lib/types";

/** Reminder-offset presets offered as one-click chips. */
const OFFSET_PRESETS: number[][] = [
    [-3, 0, 3, 7, 14],
    [0, 7, 14],
    [-7, -1, 3, 10],
];

/** Group a 16-digit card number in fours for display (`6037 9912 …`). */
export function formatCardNumber(value: string | null | undefined): string {
    return (value ?? "").replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ");
}

/** `CAL-001001` preview, mirroring the server's numbering. */
export function invoiceNumberPreview(prefix: string, seq: number): string {
    return `${prefix || "CAL"}-${String(Math.max(1, seq)).padStart(6, "0")}`;
}

/**
 * Billing settings (§6.9): three independently-saved cards — billing rules, numbering, and the
 * seller / payment details printed on invoices. Each card keeps its own draft and only sends the
 * fields that changed; server field errors render inline.
 */
export function SettingsView() {
    const t = useTranslations("Settings");
    const tc = useTranslations("Common");
    const settings = useBillingSettings();

    if (settings.isPending) {
        return (
            <div className="flex flex-col gap-4">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-64 w-full rounded-lg" />
                <Skeleton className="h-40 w-full rounded-lg" />
            </div>
        );
    }
    if (settings.isError || !settings.data) {
        return (
            <EmptyState
                icon={TriangleAlert}
                title={tc("errorTitle")}
                description={tc("error")}
                action={
                    <Button variant="outline" onClick={() => settings.refetch()}>
                        {tc("retry")}
                    </Button>
                }
            />
        );
    }
    const data = settings.data;
    return (
        <Reveal>
            <PageHeader title={t("title")} description={t("subtitle")} />
            <div className="flex max-w-3xl flex-col gap-5">
                <RulesCard key={`rules-${data.updated_at}`} settings={data} />
                <NumberingCard key={`numbering-${data.updated_at}`} settings={data} />
                <SellerCard key={`seller-${data.updated_at}`} settings={data} />
            </div>
        </Reveal>
    );
}

/** Keys whose draft differs from the saved settings. */
function diff<T extends Record<string, unknown>>(draft: T, saved: Record<string, unknown>): Partial<T> {
    const out: Partial<T> = {};
    for (const key of Object.keys(draft) as Array<keyof T>) {
        if (JSON.stringify(draft[key]) !== JSON.stringify(saved[key as string])) out[key] = draft[key];
    }
    return out;
}

function SaveFooter({
    dirty,
    pending,
    onSave,
    onReset,
}: {
    dirty: boolean;
    pending: boolean;
    onSave: () => void;
    onReset: () => void;
}) {
    const t = useTranslations("Settings");
    const tc = useTranslations("Common");
    return (
        <div className="flex w-full items-center justify-end gap-2">
            {dirty ? <span className="me-auto text-muted-foreground text-xs">{t("unsaved")}</span> : null}
            <Button variant="outline" size="sm" disabled={!dirty || pending} onClick={onReset}>
                {t("discard")}
            </Button>
            <Button size="sm" disabled={!dirty} isLoading={pending} onClick={onSave}>
                {tc("save")}
            </Button>
        </div>
    );
}

function Field({
    id,
    label,
    hint,
    error,
    children,
}: {
    id?: string;
    label: string;
    hint?: ReactNode;
    error?: string;
    children: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            {children}
            {error ? (
                <span role="alert" className="text-danger text-xs">
                    {error}
                </span>
            ) : hint ? (
                <span className="text-muted-foreground text-xs">{hint}</span>
            ) : null}
        </div>
    );
}

function useCardSave<T extends BillingSettingsInput>(initial: T, saved: BillingSettings) {
    const update = useUpdateBillingSettings();
    const [draft, setDraft] = useState<T>(initial);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const changes = diff(draft as Record<string, unknown>, saved as unknown as Record<string, unknown>);
    const dirty = Object.keys(changes).length > 0;
    function set<K extends keyof T>(key: K, value: T[K]) {
        setDraft((d) => ({ ...d, [key]: value }));
        setErrors((e) => {
            if (!(key in e)) return e;
            const next = { ...e };
            delete next[key as string];
            return next;
        });
    }
    function save() {
        update.mutate(changes as BillingSettingsInput, { onError: (err) => setErrors(fieldErrors(err)) });
    }
    return { draft, set, errors, dirty, save, pending: update.isPending, reset: () => setDraft(initial) };
}

function RulesCard({ settings }: { settings: BillingSettings }) {
    const t = useTranslations("Settings");
    const locale = useLocale();
    const card = useCardSave(
        {
            grace_days: settings.grace_days,
            suspension_threshold_days: settings.suspension_threshold_days,
            invoice_due_days: settings.invoice_due_days,
            renewal_lead_days: settings.renewal_lead_days,
            reminder_offsets: settings.reminder_offsets,
            reminders_enabled: settings.reminders_enabled,
            tax_rate_bp: settings.tax_rate_bp,
        },
        settings,
    );
    const [newOffset, setNewOffset] = useState<number | null>(null);
    const offsets = card.draft.reminder_offsets ?? [];

    function addOffset() {
        if (newOffset === null || offsets.includes(newOffset) || offsets.length >= 8) return;
        card.set(
            "reminder_offsets",
            [...offsets, newOffset].sort((a, b) => a - b),
        );
        setNewOffset(null);
    }

    const days = (key: "grace_days" | "suspension_threshold_days" | "invoice_due_days" | "renewal_lead_days", max: number) => (
        <NumberField
            id={`settings-${key}`}
            value={card.draft[key] ?? 0}
            min={0}
            max={max}
            onValueChange={(v) => card.set(key, Math.max(0, Math.round(v ?? 0)))}
            suffix={t("daysSuffix")}
            aria-invalid={Boolean(card.errors[key])}
        />
    );

    return (
        <Card
            title={t("rulesTitle")}
            description={t("rulesBody")}
            footer={<SaveFooter dirty={card.dirty} pending={card.pending} onSave={card.save} onReset={card.reset} />}
        >
            <div className="grid gap-4 sm:grid-cols-2">
                <Field id="settings-grace_days" label={t("graceDays")} hint={t("graceDaysHint")} error={card.errors.grace_days}>
                    {days("grace_days", 60)}
                </Field>
                <Field
                    id="settings-suspension_threshold_days"
                    label={t("thresholdDays")}
                    hint={t("thresholdDaysHint")}
                    error={card.errors.suspension_threshold_days}
                >
                    {days("suspension_threshold_days", 120)}
                </Field>
                <Field
                    id="settings-invoice_due_days"
                    label={t("dueDays")}
                    hint={t("dueDaysHint")}
                    error={card.errors.invoice_due_days}
                >
                    {days("invoice_due_days", 90)}
                </Field>
                <Field
                    id="settings-renewal_lead_days"
                    label={t("leadDays")}
                    hint={t("leadDaysHint")}
                    error={card.errors.renewal_lead_days}
                >
                    {days("renewal_lead_days", 60)}
                </Field>
            </div>

            <div className="mt-5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                    <Label>{t("reminderOffsets")}</Label>
                    <label className="flex items-center gap-2 text-sm">
                        <Switch
                            checked={card.draft.reminders_enabled ?? true}
                            onCheckedChange={(v) => card.set("reminders_enabled", v)}
                        />
                        {t("remindersEnabled")}
                    </label>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    {offsets.map((offset) => (
                        <span
                            key={offset}
                            className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs tabular-nums"
                        >
                            {offsetLabel(offset, locale, t)}
                            <button
                                type="button"
                                className="text-muted-foreground hover:text-foreground"
                                aria-label={t("removeOffset")}
                                disabled={offsets.length <= 1}
                                onClick={() =>
                                    card.set(
                                        "reminder_offsets",
                                        offsets.filter((o) => o !== offset),
                                    )
                                }
                            >
                                <X className="size-3" aria-hidden="true" />
                            </button>
                        </span>
                    ))}
                    <div className="flex items-center gap-1">
                        <NumberField
                            className="w-28"
                            value={newOffset}
                            nullable
                            min={-30}
                            max={60}
                            placeholder="±"
                            onValueChange={(v) => setNewOffset(v === null ? null : Math.round(v))}
                        />
                        <Button size="sm" variant="outline" onClick={addOffset} disabled={newOffset === null}>
                            <Plus className="size-3.5" aria-hidden="true" />
                            {t("addOffset")}
                        </Button>
                    </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                    {OFFSET_PRESETS.map((preset) => (
                        <button
                            key={preset.join(",")}
                            type="button"
                            dir="ltr"
                            className="rounded-md border border-border px-2 py-0.5 text-muted-foreground text-xs hover:text-foreground"
                            onClick={() => card.set("reminder_offsets", preset)}
                        >
                            {preset.map((o) => formatGrouped(o, locale)).join(" / ")}
                        </button>
                    ))}
                </div>
                <span className="text-muted-foreground text-xs">{card.errors.reminder_offsets ?? t("reminderOffsetsHint")}</span>
            </div>

            <div className="mt-5 max-w-xs">
                <Field id="settings-tax" label={t("taxRate")} hint={t("taxRateHint")} error={card.errors.tax_rate_bp}>
                    <NumberField
                        id="settings-tax"
                        value={(card.draft.tax_rate_bp ?? 0) / 100}
                        min={0}
                        max={30}
                        step={0.5}
                        format={{ maximumFractionDigits: 2 }}
                        suffix="%"
                        onValueChange={(v) => card.set("tax_rate_bp", Math.round((v ?? 0) * 100))}
                    />
                </Field>
            </div>
        </Card>
    );
}

function offsetLabel(offset: number, locale: string, t: ReturnType<typeof useTranslations<"Settings">>): string {
    const n = formatGrouped(Math.abs(offset), locale);
    if (offset === 0) return t("offsetDue");
    return offset < 0 ? t("offsetBefore", { n }) : t("offsetAfter", { n });
}

function NumberingCard({ settings }: { settings: BillingSettings }) {
    const t = useTranslations("Settings");
    const card = useCardSave({ invoice_prefix: settings.invoice_prefix, next_invoice_seq: settings.next_invoice_seq }, settings);
    return (
        <Card
            title={t("numberingTitle")}
            description={t("numberingBody")}
            footer={<SaveFooter dirty={card.dirty} pending={card.pending} onSave={card.save} onReset={card.reset} />}
        >
            <div className="grid gap-4 sm:grid-cols-3">
                <Field id="settings-prefix" label={t("prefix")} error={card.errors.invoice_prefix}>
                    <Input
                        id="settings-prefix"
                        dir="ltr"
                        className="font-mono uppercase"
                        maxLength={12}
                        value={card.draft.invoice_prefix ?? ""}
                        aria-invalid={Boolean(card.errors.invoice_prefix)}
                        onChange={(e) => card.set("invoice_prefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                    />
                </Field>
                <Field id="settings-seq" label={t("nextSeq")} hint={t("nextSeqHint")} error={card.errors.next_invoice_seq}>
                    <NumberField
                        id="settings-seq"
                        locale="en-US"
                        value={card.draft.next_invoice_seq ?? 1}
                        min={settings.next_invoice_seq}
                        onValueChange={(v) => card.set("next_invoice_seq", Math.max(1, Math.round(v ?? 1)))}
                        aria-invalid={Boolean(card.errors.next_invoice_seq)}
                    />
                </Field>
                <Field label={t("preview")}>
                    <code dir="ltr" className="flex h-9 items-center rounded-md bg-muted px-3 font-mono text-sm tabular-nums">
                        {invoiceNumberPreview(card.draft.invoice_prefix ?? "", card.draft.next_invoice_seq ?? 1)}
                    </code>
                </Field>
            </div>
        </Card>
    );
}

function SellerCard({ settings }: { settings: BillingSettings }) {
    const t = useTranslations("Settings");
    const card = useCardSave(
        {
            seller_legal_name: settings.seller_legal_name,
            seller_national_id: settings.seller_national_id,
            seller_economic_code: settings.seller_economic_code,
            seller_address: settings.seller_address,
            seller_phone: settings.seller_phone,
            bank_card_number: settings.bank_card_number,
            bank_iban: settings.bank_iban,
            bank_account_holder: settings.bank_account_holder,
            bank_name: settings.bank_name,
            reply_to_email: settings.reply_to_email,
        },
        settings,
    );
    /** Empty input → null so clearing a field really clears it server-side. */
    const text = (key: keyof typeof card.draft, ltr = false) => (
        <Input
            id={`settings-${key}`}
            dir={ltr ? "ltr" : undefined}
            className={ltr ? "font-mono" : undefined}
            value={(card.draft[key] as string | null) ?? ""}
            aria-invalid={Boolean(card.errors[key])}
            onChange={(e) => card.set(key, e.target.value.trim() === "" ? null : e.target.value)}
        />
    );
    return (
        <Card
            title={t("sellerTitle")}
            description={t("sellerBody")}
            footer={<SaveFooter dirty={card.dirty} pending={card.pending} onSave={card.save} onReset={card.reset} />}
        >
            <div className="grid gap-4 sm:grid-cols-2">
                <Field id="settings-seller_legal_name" label={t("legalName")} error={card.errors.seller_legal_name}>
                    {text("seller_legal_name")}
                </Field>
                <Field id="settings-seller_phone" label={t("phone")} error={card.errors.seller_phone}>
                    {text("seller_phone", true)}
                </Field>
                <Field id="settings-seller_national_id" label={t("nationalId")} error={card.errors.seller_national_id}>
                    {text("seller_national_id", true)}
                </Field>
                <Field id="settings-seller_economic_code" label={t("economicCode")} error={card.errors.seller_economic_code}>
                    {text("seller_economic_code", true)}
                </Field>
                <div className="sm:col-span-2">
                    <Field id="settings-seller_address" label={t("address")} error={card.errors.seller_address}>
                        <Textarea
                            id="settings-seller_address"
                            rows={2}
                            value={card.draft.seller_address ?? ""}
                            onChange={(e) => card.set("seller_address", e.target.value.trim() === "" ? null : e.target.value)}
                        />
                    </Field>
                </div>
                <Field
                    id="settings-bank_card_number"
                    label={t("cardNumber")}
                    hint={card.draft.bank_card_number ? formatCardNumber(card.draft.bank_card_number) : t("cardNumberHint")}
                    error={card.errors.bank_card_number}
                >
                    {text("bank_card_number", true)}
                </Field>
                <Field id="settings-bank_iban" label={t("iban")} hint={t("ibanHint")} error={card.errors.bank_iban}>
                    {text("bank_iban", true)}
                </Field>
                <Field id="settings-bank_account_holder" label={t("accountHolder")} error={card.errors.bank_account_holder}>
                    {text("bank_account_holder")}
                </Field>
                <Field id="settings-bank_name" label={t("bankName")} error={card.errors.bank_name}>
                    {text("bank_name")}
                </Field>
                <Field
                    id="settings-reply_to_email"
                    label={t("replyTo")}
                    hint={t("replyToHint")}
                    error={card.errors.reply_to_email}
                >
                    {text("reply_to_email", true)}
                </Field>
            </div>
            <div className="mt-5 rounded-md border border-border border-dashed p-3 text-sm">
                <p className="mb-1 font-medium text-muted-foreground text-xs">{t("footerPreview")}</p>
                <p>{card.draft.seller_legal_name ?? "—"}</p>
                {card.draft.bank_card_number ? (
                    <p>
                        {t("cardNumber")}:{" "}
                        <span dir="ltr" className="font-mono tabular-nums">
                            {formatCardNumber(card.draft.bank_card_number)}
                        </span>
                    </p>
                ) : null}
                {card.draft.bank_iban ? (
                    <p>
                        {t("iban")}:{" "}
                        <span dir="ltr" className="font-mono">
                            {card.draft.bank_iban}
                        </span>
                    </p>
                ) : null}
                {card.draft.bank_account_holder ? (
                    <p>
                        {t("accountHolder")}: {card.draft.bank_account_holder}
                    </p>
                ) : null}
            </div>
        </Card>
    );
}
