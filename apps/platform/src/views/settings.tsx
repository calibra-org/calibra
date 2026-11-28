"use client";

import { StickyActionBar } from "@calibra/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Code } from "#/components/Code";
import { PageHeader } from "#/components/PageHeader";
import { Page } from "#/components/Panel";
import { Reveal } from "#/components/Reveal";
import { Segmented } from "#/components/Segmented";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { Check, Plus, TriangleAlert } from "#/icons";
import { fieldErrors } from "#/lib/errors";
import { formatGrouped } from "#/lib/format";
import { type BillingSettingsInput, useBillingSettings, useUpdateBillingSettings } from "#/lib/queries";
import type { BillingSettings } from "#/lib/types";
import { cn } from "#/lib/utils";

/** One-click reminder days, relative to the due date (negative = before). */
const BEFORE_CHOICES = [-14, -7, -3, -1];
const AFTER_CHOICES = [1, 3, 7, 14, 30];
const MAX_OFFSETS = 8;

/** Group a 16-digit card number in fours for display (`6037 9912 …`). */
export function formatCardNumber(value: string | null | undefined): string {
    return (value ?? "").replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ");
}

/** `CAL-001001` preview, mirroring the server's numbering. */
export function invoiceNumberPreview(prefix: string, seq: number): string {
    return `${prefix || "CAL"}-${String(Math.max(1, seq)).padStart(6, "0")}`;
}

type Draft = Required<BillingSettingsInput>;

function draftOf(s: BillingSettings): Draft {
    return {
        grace_days: s.grace_days,
        suspension_threshold_days: s.suspension_threshold_days,
        invoice_due_days: s.invoice_due_days,
        renewal_lead_days: s.renewal_lead_days,
        reminder_offsets: s.reminder_offsets,
        reminders_enabled: s.reminders_enabled,
        tax_rate_bp: s.tax_rate_bp,
        invoice_prefix: s.invoice_prefix,
        next_invoice_seq: s.next_invoice_seq,
        seller_legal_name: s.seller_legal_name,
        seller_national_id: s.seller_national_id,
        seller_economic_code: s.seller_economic_code,
        seller_address: s.seller_address,
        seller_phone: s.seller_phone,
        bank_card_number: s.bank_card_number,
        bank_iban: s.bank_iban,
        bank_account_holder: s.bank_account_holder,
        bank_name: s.bank_name,
        reply_to_email: s.reply_to_email,
    } as Draft;
}

/** Keys whose draft differs from the saved settings. */
function diff(draft: Draft, saved: Draft): BillingSettingsInput {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(draft) as Array<keyof Draft>) {
        if (JSON.stringify(draft[key]) !== JSON.stringify(saved[key])) out[key] = draft[key];
    }
    return out as BillingSettingsInput;
}

/**
 * Billing settings (§6.9) as a settings page: each section is a label / description column beside
 * its controls, and one sticky save bar appears as soon as anything differs from the saved values
 * (only the changed fields are sent; server field errors render inline).
 */
export function SettingsView() {
    const t = useTranslations("Settings");
    const tc = useTranslations("Common");
    const settings = useBillingSettings();

    if (settings.isPending) {
        return (
            <Page className="max-w-5xl">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-64 w-full rounded-lg" />
                <Skeleton className="h-40 w-full rounded-lg" />
            </Page>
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
    return (
        <Reveal>
            <Page className="max-w-5xl">
                <PageHeader title={t("title")} description={t("subtitle")} />
                <SettingsForm key={settings.data.updated_at} settings={settings.data} />
            </Page>
        </Reveal>
    );
}

function SettingsForm({ settings }: { settings: BillingSettings }) {
    const t = useTranslations("Settings");
    const tc = useTranslations("Common");
    const update = useUpdateBillingSettings();
    const saved = draftOf(settings);
    const [draft, setDraft] = useState<Draft>(saved);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const changes = diff(draft, saved);
    const dirty = Object.keys(changes).length > 0;

    function set<K extends keyof Draft>(key: K, value: Draft[K]) {
        setDraft((d) => ({ ...d, [key]: value }));
        setErrors((e) => {
            if (!(key in e)) return e;
            const next = { ...e };
            delete next[key as string];
            return next;
        });
    }
    function save() {
        update.mutate(changes, { onError: (err) => setErrors(fieldErrors(err)) });
    }

    const form = { draft, set, errors };
    return (
        <>
            <div className="flex flex-col divide-y divide-border/60">
                <Section title={t("rulesTitle")} description={t("rulesBody")}>
                    <RulesFields {...form} />
                </Section>
                <Section title={t("remindersTitle")} description={t("remindersBody")}>
                    <ReminderFields {...form} />
                </Section>
                <Section title={t("numberingTitle")} description={t("numberingBody")}>
                    <NumberingFields {...form} minSeq={settings.next_invoice_seq} />
                </Section>
                <Section title={t("sellerTitle")} description={t("sellerBody")}>
                    <SellerFields {...form} />
                </Section>
            </div>
            <StickyActionBar open={dirty} ariaLabel={t("unsaved")}>
                <div className="flex items-center gap-3">
                    <span className="text-sm">{t("unsavedCount", { count: Object.keys(changes).length })}</span>
                    <Button variant="ghost" size="sm" disabled={update.isPending} onClick={() => setDraft(saved)}>
                        {t("discard")}
                    </Button>
                    <Button size="sm" isLoading={update.isPending} onClick={save}>
                        {tc("save")}
                    </Button>
                </div>
            </StickyActionBar>
        </>
    );
}

interface FormProps {
    draft: Draft;
    set: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
    errors: Record<string, string>;
}

/** Settings section: title + description on the start column, the controls panel beside it. */
function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
    return (
        <section className="grid gap-4 py-6 first:pt-1 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
            <div className="flex flex-col gap-1">
                <h2 className="font-semibold text-sm">{title}</h2>
                <p className="text-muted-foreground text-xs leading-relaxed">{description}</p>
            </div>
            <div className="mission-panel p-5">{children}</div>
        </section>
    );
}

function Field({
    id,
    label,
    hint,
    error,
    children,
    className,
}: {
    id?: string;
    label: string;
    hint?: ReactNode;
    error?: string;
    children: ReactNode;
    className?: string;
}) {
    return (
        <div className={cn("flex flex-col gap-1.5", className)}>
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

function RulesFields({ draft, set, errors }: FormProps) {
    const t = useTranslations("Settings");
    const days = (key: "grace_days" | "suspension_threshold_days" | "invoice_due_days" | "renewal_lead_days", max: number) => (
        <NumberField
            id={`settings-${key}`}
            value={draft[key] ?? 0}
            min={0}
            max={max}
            onValueChange={(v) => set(key, Math.max(0, Math.round(v ?? 0)))}
            suffix={t("daysSuffix")}
            aria-invalid={Boolean(errors[key])}
        />
    );
    return (
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
            <Field id="settings-invoice_due_days" label={t("dueDays")} hint={t("dueDaysHint")} error={errors.invoice_due_days}>
                {days("invoice_due_days", 90)}
            </Field>
            <Field id="settings-grace_days" label={t("graceDays")} hint={t("graceDaysHint")} error={errors.grace_days}>
                {days("grace_days", 60)}
            </Field>
            <Field
                id="settings-suspension_threshold_days"
                label={t("thresholdDays")}
                hint={t("thresholdDaysHint")}
                error={errors.suspension_threshold_days}
            >
                {days("suspension_threshold_days", 120)}
            </Field>
            <Field
                id="settings-renewal_lead_days"
                label={t("leadDays")}
                hint={t("leadDaysHint")}
                error={errors.renewal_lead_days}
            >
                {days("renewal_lead_days", 60)}
            </Field>
            <Field id="settings-tax" label={t("taxRate")} hint={t("taxRateHint")} error={errors.tax_rate_bp}>
                <NumberField
                    id="settings-tax"
                    value={(draft.tax_rate_bp ?? 0) / 100}
                    min={0}
                    max={30}
                    step={0.5}
                    format={{ maximumFractionDigits: 2 }}
                    suffix="%"
                    onValueChange={(v) => set("tax_rate_bp", Math.round((v ?? 0) * 100))}
                />
            </Field>
        </div>
    );
}

/**
 * Reminder days as three groups of toggles — before the due date, on it, after it — so the
 * before / after meaning is in the layout, not in a sign. A custom day (with its own before / after
 * switch) covers anything the presets don't; any saved custom day shows up as a toggle too.
 */
function ReminderFields({ draft, set, errors }: FormProps) {
    const t = useTranslations("Settings");
    const locale = useLocale();
    const offsets = draft.reminder_offsets ?? [];
    const enabled = draft.reminders_enabled ?? true;
    const [customDays, setCustomDays] = useState<number | null>(null);
    const [customSide, setCustomSide] = useState<"before" | "after">("before");
    const full = offsets.length >= MAX_OFFSETS;

    const before = [...new Set([...BEFORE_CHOICES, ...offsets.filter((o) => o < 0)])].sort((a, b) => a - b);
    const after = [...new Set([...AFTER_CHOICES, ...offsets.filter((o) => o > 0)])].sort((a, b) => a - b);

    function toggle(offset: number) {
        if (offsets.includes(offset)) {
            if (offsets.length <= 1) return;
            set(
                "reminder_offsets",
                offsets.filter((o) => o !== offset),
            );
        } else if (!full) {
            set(
                "reminder_offsets",
                [...offsets, offset].sort((a, b) => a - b),
            );
        }
    }
    function addCustom() {
        if (customDays === null || customDays <= 0) return;
        const offset = customSide === "before" ? -customDays : customDays;
        if (!offsets.includes(offset)) toggle(offset);
        setCustomDays(null);
    }

    const chip = (offset: number, label: string) => {
        const on = offsets.includes(offset);
        return (
            <button
                key={offset}
                type="button"
                aria-pressed={on}
                disabled={!enabled || (!on && full) || (on && offsets.length <= 1)}
                onClick={() => toggle(offset)}
                className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
                    on
                        ? "border-primary/40 bg-primary/12 text-foreground"
                        : "border-input text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                )}
            >
                {on ? <Check className="size-3.5 text-primary" aria-hidden="true" /> : null}
                {label}
            </button>
        );
    };
    const n = (o: number) => formatGrouped(Math.abs(o), locale);

    return (
        <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-4">
                <span className="flex flex-col gap-0.5">
                    <Label htmlFor="settings-reminders_enabled">{t("remindersEnabled")}</Label>
                    <span className="text-muted-foreground text-xs">{t("remindersEnabledHint")}</span>
                </span>
                <Switch id="settings-reminders_enabled" checked={enabled} onCheckedChange={(v) => set("reminders_enabled", v)} />
            </div>

            <div className={cn("flex flex-col gap-4", !enabled && "opacity-60")}>
                <ReminderGroup label={t("groupBefore")}>{before.map((o) => chip(o, t("chipDays", { n: n(o) })))}</ReminderGroup>
                <ReminderGroup label={t("groupOnDue")}>{chip(0, t("offsetDue"))}</ReminderGroup>
                <ReminderGroup label={t("groupAfter")}>{after.map((o) => chip(o, t("chipDays", { n: n(o) })))}</ReminderGroup>
                <ReminderGroup label={t("groupCustom")}>
                    <div className="flex flex-wrap items-center gap-2">
                        <NumberField
                            className="w-28"
                            value={customDays}
                            nullable
                            min={1}
                            max={customSide === "before" ? 30 : 60}
                            suffix={t("daysSuffix")}
                            disabled={!enabled || full}
                            aria-label={t("customDays")}
                            onValueChange={(v) => setCustomDays(v === null ? null : Math.round(v))}
                        />
                        <Segmented
                            ariaLabel={t("customSide")}
                            size="sm"
                            value={customSide}
                            onValueChange={setCustomSide}
                            options={[
                                { value: "before", label: t("sideBefore") },
                                { value: "after", label: t("sideAfter") },
                            ]}
                        />
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={addCustom}
                            disabled={!enabled || full || customDays === null || customDays <= 0}
                        >
                            <Plus className="size-3.5" aria-hidden="true" />
                            {t("addOffset")}
                        </Button>
                    </div>
                </ReminderGroup>
            </div>
            <p className={cn("text-xs", errors.reminder_offsets ? "text-danger" : "text-muted-foreground")}>
                {errors.reminder_offsets ??
                    t("reminderSummary", {
                        count: offsets.length,
                        max: formatGrouped(MAX_OFFSETS, locale),
                        n: formatGrouped(offsets.length, locale),
                    })}
            </p>
        </div>
    );
}

function ReminderGroup({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="grid items-center gap-2 sm:grid-cols-[7rem_minmax(0,1fr)]">
            <span className="text-muted-foreground text-xs">{label}</span>
            <div className="flex flex-wrap gap-1.5">{children}</div>
        </div>
    );
}

function NumberingFields({ draft, set, errors, minSeq }: FormProps & { minSeq: number }) {
    const t = useTranslations("Settings");
    return (
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-3">
            <Field id="settings-prefix" label={t("prefix")} error={errors.invoice_prefix}>
                <Input
                    id="settings-prefix"
                    dir="ltr"
                    className="font-mono uppercase"
                    maxLength={12}
                    value={draft.invoice_prefix ?? ""}
                    aria-invalid={Boolean(errors.invoice_prefix)}
                    onChange={(e) => set("invoice_prefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                />
            </Field>
            <Field id="settings-seq" label={t("nextSeq")} hint={t("nextSeqHint")} error={errors.next_invoice_seq}>
                <NumberField
                    id="settings-seq"
                    locale="en-US"
                    value={draft.next_invoice_seq ?? 1}
                    min={minSeq}
                    onValueChange={(v) => set("next_invoice_seq", Math.max(1, Math.round(v ?? 1)))}
                    aria-invalid={Boolean(errors.next_invoice_seq)}
                />
            </Field>
            <Field label={t("preview")}>
                <div className="flex h-9 items-center rounded-md border border-border/60 border-dashed px-3">
                    <Code bare className="font-medium text-sm">
                        {invoiceNumberPreview(draft.invoice_prefix ?? "", draft.next_invoice_seq ?? 1)}
                    </Code>
                </div>
            </Field>
        </div>
    );
}

function SellerFields({ draft, set, errors }: FormProps) {
    const t = useTranslations("Settings");
    /** Empty input → null so clearing a field really clears it server-side. */
    const text = (key: keyof Draft, ltr = false) => (
        <Input
            id={`settings-${key}`}
            dir={ltr ? "ltr" : undefined}
            className={ltr ? "font-mono" : undefined}
            value={(draft[key] as string | null) ?? ""}
            aria-invalid={Boolean(errors[key])}
            onChange={(e) => set(key, (e.target.value.trim() === "" ? null : e.target.value) as never)}
        />
    );
    return (
        <div className="flex flex-col gap-6">
            <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                <Field id="settings-seller_legal_name" label={t("legalName")} error={errors.seller_legal_name}>
                    {text("seller_legal_name")}
                </Field>
                <Field id="settings-seller_phone" label={t("phone")} error={errors.seller_phone}>
                    {text("seller_phone", true)}
                </Field>
                <Field id="settings-seller_national_id" label={t("nationalId")} error={errors.seller_national_id}>
                    {text("seller_national_id", true)}
                </Field>
                <Field id="settings-seller_economic_code" label={t("economicCode")} error={errors.seller_economic_code}>
                    {text("seller_economic_code", true)}
                </Field>
                <Field id="settings-seller_address" label={t("address")} error={errors.seller_address} className="sm:col-span-2">
                    <Textarea
                        id="settings-seller_address"
                        rows={2}
                        value={draft.seller_address ?? ""}
                        onChange={(e) => set("seller_address", e.target.value.trim() === "" ? null : e.target.value)}
                    />
                </Field>
            </div>
            <div className="grid gap-x-6 gap-y-5 border-border/60 border-t pt-5 sm:grid-cols-2">
                <Field
                    id="settings-bank_card_number"
                    label={t("cardNumber")}
                    hint={draft.bank_card_number ? formatCardNumber(draft.bank_card_number) : t("cardNumberHint")}
                    error={errors.bank_card_number}
                >
                    {text("bank_card_number", true)}
                </Field>
                <Field id="settings-bank_iban" label={t("iban")} hint={t("ibanHint")} error={errors.bank_iban}>
                    {text("bank_iban", true)}
                </Field>
                <Field id="settings-bank_account_holder" label={t("accountHolder")} error={errors.bank_account_holder}>
                    {text("bank_account_holder")}
                </Field>
                <Field id="settings-bank_name" label={t("bankName")} error={errors.bank_name}>
                    {text("bank_name")}
                </Field>
                <Field id="settings-reply_to_email" label={t("replyTo")} hint={t("replyToHint")} error={errors.reply_to_email}>
                    {text("reply_to_email", true)}
                </Field>
            </div>
            <div className="rounded-md border border-border/60 border-dashed p-3 text-sm">
                <p className="mb-1.5 font-medium text-muted-foreground text-xs">{t("footerPreview")}</p>
                <p>{draft.seller_legal_name ?? "—"}</p>
                {draft.bank_card_number ? (
                    <p>
                        {t("cardNumber")}: <Code bare>{formatCardNumber(draft.bank_card_number)}</Code>
                    </p>
                ) : null}
                {draft.bank_iban ? (
                    <p>
                        {t("iban")}: <Code bare>{draft.bank_iban}</Code>
                    </p>
                ) : null}
                {draft.bank_account_holder ? (
                    <p>
                        {t("accountHolder")}: {draft.bank_account_holder}
                    </p>
                ) : null}
            </div>
        </div>
    );
}
