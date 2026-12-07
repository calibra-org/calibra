"use client";

import { SegmentedControl, SegmentedControlItem } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";

import { Code } from "#/components/Code";
import { ConsoleSelect } from "#/components/ConsoleSelect";
import { MoneyInput } from "#/components/MoneyInput";
import { OwnerAttachedCard, OwnerHandoffCard } from "#/components/OwnerHandoffCard";
import { PageHeader } from "#/components/PageHeader";
import { FormSection, Page } from "#/components/Panel";
import { useCurrencyOptions } from "#/components/shop/currency-options";
import { Button, Anchor } from "#/components/ui/button";
import { Card, CardContent } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Switch } from "#/components/ui/switch";
import { ArrowStart, CheckCircle2, Store } from "#/icons";
import { fieldErrors, serverMessage } from "#/lib/errors";
import { formatMoneyExact, formatMoneyZero } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { type ProvisionInput, templateOptions, usePlans, useProvisionTenant, useStorefrontTemplates } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { ProvisionedTenant } from "#/lib/types";

const SHOP_SUFFIX = "raayti.com";

/**
 * Slug suggestion from the shop name: lowercase ASCII letters and digits joined by single hyphens.
 * A Persian name yields nothing, leaving the slug for the operator to type.
 */
function slugFromName(name: string): string {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40);
}

type FormState = Required<Pick<ProvisionInput, "slug" | "name" | "currency_code" | "primary_locale" | "template_key">> & {
    plan_key: string;
    owner_email: string;
    owner_phone: string;
    send_invite: boolean;
    billing_cycle: "monthly" | "yearly";
    /** Null until the operator edits it — then the plan's trial days stop being the default. */
    trial_days: number | null;
    custom_price: boolean;
    price_override: number;
    /** Null until edited — then the plan's setup fee stops being the default. */
    setup_fee: number | null;
    billing_email: string;
};

export function NewShopView() {
    const t = useTranslations("NewShop");
    const tc = useTranslations("Common");
    const tp = useTranslations("Plans");
    const currencyOptions = useCurrencyOptions();
    const locale = useLocale();
    /** A zero list price reads "free", the way the plans catalogue shows it — never `۰ تومان`. */
    const planPrice = (minor: number) => (minor > 0 ? formatMoneyExact(minor, locale) : tp("free"));
    const router = useRouter();
    const plans = usePlans();
    const templates = useStorefrontTemplates();
    const provision = useProvisionTenant();

    const [form, setForm] = useState<FormState>({
        slug: "",
        name: "",
        plan_key: "",
        currency_code: "IRR",
        primary_locale: "fa",
        /** Empty until the operator picks one: the registry's `is_default` template is preselected. */
        template_key: "",
        owner_email: "",
        owner_phone: "",
        send_invite: true,
        billing_cycle: "monthly",
        trial_days: null,
        custom_price: false,
        price_override: 0,
        setup_fee: null,
        billing_email: "",
    });
    const [created, setCreated] = useState<ProvisionedTenant | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    /** Default to the plan flagged `is_default` (not merely the first row). */
    const defaultPlan = plans.data?.find((p) => p.is_default) ?? plans.data?.[0];
    const planKey = form.plan_key || defaultPlan?.key || "";
    const plan = plans.data?.find((p) => p.key === planKey);
    const listPrice = plan ? (form.billing_cycle === "yearly" ? plan.yearly_price : plan.monthly_price) : 0;
    const trialDays = form.trial_days ?? plan?.trial_days ?? 0;
    const setupFee = form.setup_fee ?? plan?.setup_fee ?? 0;
    const templateKey = form.template_key || templates.data?.find((tpl) => tpl.is_default)?.key || templates.data?.[0]?.key || "";

    /** Once the operator types a slug it is theirs; until then it follows the name (Latin names only). */
    const [slugTouched, setSlugTouched] = useState(false);

    function onName(name: string) {
        set("name", name);
        if (!slugTouched) set("slug", slugFromName(name));
    }

    function set<K extends keyof FormState>(key: K, value: FormState[K]) {
        setForm((f) => ({ ...f, [key]: value }));
        setErrors((e) => {
            if (!(key in e)) return e;
            const next = { ...e };
            delete next[key];
            return next;
        });
    }

    function onSubmit(e: FormEvent) {
        e.preventDefault();
        setFormError(null);
        if (!form.owner_email && !form.owner_phone) {
            setErrors({ owner_email: t("ownerRequired") });
            return;
        }
        provision.mutate(
            {
                slug: form.slug,
                name: form.name,
                plan_key: planKey,
                currency_code: form.currency_code,
                primary_locale: form.primary_locale,
                template_key: templateKey || undefined,
                owner_email: form.owner_email || undefined,
                owner_phone: form.owner_phone || undefined,
                send_invite: form.owner_email ? form.send_invite : false,
                billing_cycle: form.billing_cycle,
                trial_days: trialDays,
                setup_fee: setupFee,
                price_override: form.custom_price ? form.price_override : null,
                billing_email: form.billing_email || undefined,
            },
            {
                onSuccess: setCreated,
                onError: (err) => {
                    const fields = fieldErrors(err);
                    setErrors(fields);
                    if (Object.keys(fields).length === 0) setFormError(serverMessage(err) ?? t("genericError"));
                },
            },
        );
    }

    if (created) {
        return (
            <div className="mx-auto flex max-w-lg flex-col gap-4">
                <Card>
                    <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
                        <CheckCircle2 className="size-10 text-success" aria-hidden="true" />
                        <div>
                            <h2 className="font-semibold text-lg">{t("success")}</h2>
                            <p className="mt-1 text-muted-foreground text-sm">{t("successBody", { name: created.name })}</p>
                        </div>
                        <Code>{created.shop_url}</Code>
                        {created.setup_invoice ? (
                            <p className="text-sm">
                                {t("setupInvoiceIssued", {
                                    number: created.setup_invoice.number,
                                    amount: formatMoneyExact(created.setup_invoice.total, locale),
                                })}{" "}
                                <Link
                                    href={routes.billing.invoice.generate({ id: created.setup_invoice.id })}
                                    className="text-link hover:underline"
                                >
                                    {t("viewInvoice")}
                                </Link>
                            </p>
                        ) : null}
                    </CardContent>
                </Card>
                {created.owner_credentials ? (
                    <OwnerHandoffCard
                        tenantId={created.id}
                        shopName={created.name}
                        shopUrl={created.shop_url}
                        credentials={created.owner_credentials}
                        inviteSent={created.owner_credentials.invite_sent}
                        inviteEmail={form.owner_email || null}
                    />
                ) : (
                    <OwnerAttachedCard
                        shopName={created.name}
                        shopUrl={created.shop_url}
                        adminUrl={created.admin_url}
                        login={form.owner_email || form.owner_phone}
                    />
                )}
                <div className="flex justify-center gap-2">
                    <Button variant="primary" render={<Link href={routes.tenants.detail.generate({ id: created.id })} />}>
                        {t("viewDetail")}
                    </Button>
                    {created.setup_invoice ? (
                        <Button
                            variant="outline"
                            render={<Link href={routes.tenants.detail.generate({ id: created.id }, { tab: "billing" })} />}
                        >
                            {t("recordPayment")}
                        </Button>
                    ) : null}
                    <Button variant="outline" render={<Anchor href={created.shop_url} target="_blank" rel="noopener" />}>
                        {t("openShop")}
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <Page className="max-w-5xl">
            <div className="flex flex-col gap-2">
                <Button
                    variant="ghost"
                    size="xs"
                    className="-ms-2 w-fit text-muted-foreground"
                    onClick={() => router.push(routes.tenants.list.generate())}
                >
                    <ArrowStart className="size-3.5" aria-hidden="true" />
                    {t("back")}
                </Button>
                <PageHeader title={t("title")} description={t("subtitle")} />
            </div>

            <form onSubmit={onSubmit} noValidate>
                <div className="flex flex-col divide-y divide-border-subtle">
                    <FormSection title={t("sectionShop")} description={t("sectionShopHint")}>
                        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                            <Field id="name" label={t("name")} error={errors.name}>
                                <Input
                                    id="name"
                                    required
                                    value={form.name}
                                    aria-invalid={Boolean(errors.name)}
                                    onChange={(e) => onName(e.target.value)}
                                />
                            </Field>
                            <Field
                                id="slug"
                                label={t("slug")}
                                hint={<Code bare>{`${form.slug || "your-shop"}.${SHOP_SUFFIX}`}</Code>}
                                error={errors.slug}
                            >
                                <Input
                                    id="slug"
                                    required
                                    dir="ltr"
                                    value={form.slug}
                                    aria-invalid={Boolean(errors.slug)}
                                    onChange={(e) => {
                                        setSlugTouched(true);
                                        set("slug", e.target.value.toLowerCase());
                                    }}
                                    placeholder="my-shop"
                                />
                            </Field>
                            <Field id="plan" label={t("plan")} error={errors.plan_key}>
                                <ConsoleSelect
                                    ariaLabel={t("plan")}
                                    value={planKey}
                                    onValueChange={(v) => set("plan_key", v)}
                                    options={(plans.data ?? []).map((p) => ({ value: p.key, label: p.name }))}
                                />
                            </Field>
                            <Field id="currency" label={t("currency")} error={errors.currency_code}>
                                <ConsoleSelect
                                    ariaLabel={t("currency")}
                                    value={form.currency_code}
                                    onValueChange={(v) => set("currency_code", v)}
                                    options={currencyOptions}
                                />
                            </Field>
                            <Field id="locale" label={t("locale")}>
                                <ConsoleSelect
                                    ariaLabel={t("locale")}
                                    value={form.primary_locale}
                                    onValueChange={(v) => set("primary_locale", v)}
                                    options={[
                                        { value: "fa", label: "فارسی" },
                                        { value: "en", label: "English" },
                                    ]}
                                />
                            </Field>
                            <Field id="template" label={t("templateKey")} error={errors.template_key}>
                                <ConsoleSelect
                                    ariaLabel={t("templateKey")}
                                    value={templateKey}
                                    onValueChange={(v) => set("template_key", v)}
                                    options={templateOptions(templates.data)}
                                />
                            </Field>
                        </div>
                    </FormSection>

                    <FormSection title={t("sectionOwner")} description={t("ownerHint")}>
                        <div className="flex flex-col gap-5">
                            <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                                <Field id="owner-email" label={t("ownerEmail")} error={errors.owner_email}>
                                    <Input
                                        id="owner-email"
                                        type="email"
                                        dir="ltr"
                                        value={form.owner_email}
                                        aria-invalid={Boolean(errors.owner_email)}
                                        onChange={(e) => set("owner_email", e.target.value)}
                                        placeholder="owner@shop.com"
                                    />
                                </Field>
                                <Field id="owner-phone" label={t("ownerPhone")} error={errors.owner_phone}>
                                    <Input
                                        id="owner-phone"
                                        type="tel"
                                        dir="ltr"
                                        value={form.owner_phone}
                                        aria-invalid={Boolean(errors.owner_phone)}
                                        onChange={(e) => set("owner_phone", e.target.value)}
                                        placeholder="+989121234567"
                                    />
                                </Field>
                            </div>
                            <label className="flex items-center gap-2 text-sm">
                                <Switch
                                    checked={form.send_invite && Boolean(form.owner_email)}
                                    disabled={!form.owner_email}
                                    onCheckedChange={(v) => set("send_invite", v)}
                                />
                                {t("sendInvite")}
                            </label>
                        </div>
                    </FormSection>

                    <FormSection
                        title={t("sectionBilling")}
                        description={
                            plan
                                ? t("planPrices", {
                                      monthly: planPrice(plan.monthly_price),
                                      yearly: planPrice(plan.yearly_price),
                                  })
                                : undefined
                        }
                    >
                        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <Label>{t("billingCycle")}</Label>
                                <SegmentedControl
                                    aria-label={t("billingCycle")}
                                    size="md"
                                    value={form.billing_cycle}
                                    onValueChange={(v) => set("billing_cycle", v)}
                                >
                                    <SegmentedControlItem value="monthly">{t("cycleMonthly")}</SegmentedControlItem>
                                    <SegmentedControlItem value="yearly">{t("cycleYearly")}</SegmentedControlItem>
                                </SegmentedControl>
                            </div>
                            <Field id="trial-days" label={t("trialDays")} error={errors.trial_days}>
                                <NumberField
                                    id="trial-days"
                                    value={trialDays}
                                    min={0}
                                    max={90}
                                    onValueChange={(v) => set("trial_days", Math.max(0, Math.min(90, Math.round(v ?? 0))))}
                                />
                            </Field>
                            <Field id="setup-fee" label={t("setupFee")} hint={t("setupFeeHint")} error={errors.setup_fee}>
                                <MoneyInput id="setup-fee" value={setupFee} onValueChange={(v) => set("setup_fee", v)} />
                            </Field>
                            <Field
                                id="billing-email"
                                label={t("billingEmail")}
                                hint={t("billingEmailHint")}
                                error={errors.billing_email}
                            >
                                <Input
                                    id="billing-email"
                                    type="email"
                                    dir="ltr"
                                    value={form.billing_email}
                                    placeholder={form.owner_email || "billing@shop.com"}
                                    aria-invalid={Boolean(errors.billing_email)}
                                    onChange={(e) => set("billing_email", e.target.value)}
                                />
                            </Field>
                            <div className="flex flex-col gap-1.5">
                                <label className="flex items-center gap-2 text-sm">
                                    <Switch
                                        checked={form.custom_price}
                                        onCheckedChange={(v) => {
                                            set("custom_price", v);
                                            if (v) set("price_override", listPrice);
                                        }}
                                    />
                                    {t("customPrice")}
                                </label>
                                {form.custom_price ? (
                                    <MoneyInput
                                        value={form.price_override}
                                        onValueChange={(v) => set("price_override", v)}
                                        invalid={Boolean(errors.price_override)}
                                    />
                                ) : (
                                    <span className="text-muted-foreground text-xs">
                                        {t("listPrice", {
                                            price: listPrice > 0 ? formatMoneyExact(listPrice, locale) : formatMoneyZero(locale),
                                        })}
                                    </span>
                                )}
                            </div>
                        </div>
                    </FormSection>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 border-border-subtle border-t pt-5 lg:ms-[calc(15rem+2.5rem)]">
                    {formError ? (
                        <p role="alert" className="me-auto text-danger text-sm">
                            {formError}
                        </p>
                    ) : null}
                    <Button type="button" variant="ghost" onClick={() => router.push(routes.tenants.list.generate())}>
                        {tc("cancel")}
                    </Button>
                    {/* oxlint-disable-next-line raayti/single-primary-action -- the form submit and the success view's "View shop" never render together */}
                    <Button variant="primary" type="submit" isLoading={provision.isPending}>
                        <Store className="size-4" aria-hidden="true" />
                        {t("submit")}
                    </Button>
                </div>
            </form>
        </Page>
    );
}

function Field({
    id,
    label,
    hint,
    error,
    children,
}: {
    id: string;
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
