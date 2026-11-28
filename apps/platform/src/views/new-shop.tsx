"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState } from "react";

import { ConsoleSelect } from "#/components/ConsoleSelect";
import { OwnerHandoffCard } from "#/components/OwnerHandoffCard";
import { PageHeader } from "#/components/PageHeader";
import { Button } from "#/components/ui/button";
import { Card, CardContent } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Switch } from "#/components/ui/switch";
import { ArrowStart, CheckCircle2 } from "#/icons";
import { fieldErrors, serverMessage } from "#/lib/errors";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { type ProvisionInput, usePlans, useProvisionTenant } from "#/lib/queries";
import type { ProvisionedTenant } from "#/lib/types";

const SHOP_SUFFIX = "shops.calibra.app";

type FormState = Required<Pick<ProvisionInput, "slug" | "name" | "currency_code" | "primary_locale" | "template_key">> & {
    plan_key: string;
    owner_email: string;
    owner_phone: string;
    send_invite: boolean;
};

export function NewShopView() {
    const t = useTranslations("NewShop");
    const router = useRouter();
    const plans = usePlans();
    const provision = useProvisionTenant();

    const [form, setForm] = useState<FormState>({
        slug: "",
        name: "",
        plan_key: "",
        currency_code: "IRR",
        primary_locale: "fa",
        template_key: "default",
        owner_email: "",
        owner_phone: "",
        send_invite: true,
    });
    const [created, setCreated] = useState<ProvisionedTenant | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    /** Default to the plan flagged `is_default` (not merely the first row). */
    const defaultPlan = plans.data?.find((p) => p.is_default) ?? plans.data?.[0];
    const planKey = form.plan_key || defaultPlan?.key || "";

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
                template_key: form.template_key || undefined,
                owner_email: form.owner_email || undefined,
                owner_phone: form.owner_phone || undefined,
                send_invite: form.owner_email ? form.send_invite : false,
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
                        <code className="rounded bg-muted px-2 py-1 text-xs" dir="ltr">
                            {created.shop_url}
                        </code>
                    </CardContent>
                </Card>
                <OwnerHandoffCard
                    tenantId={created.id}
                    shopName={created.name}
                    shopUrl={created.shop_url}
                    credentials={created.owner_credentials}
                    inviteSent={created.owner_credentials.invite_sent}
                    inviteEmail={form.owner_email || null}
                />
                <div className="flex justify-center gap-2">
                    <Button asChild>
                        <Link href={`/tenants/${created.id}`}>{t("viewDetail")}</Link>
                    </Button>
                    <Button asChild variant="outline">
                        <a href={created.shop_url} target="_blank" rel="noopener">
                            {t("openShop")}
                        </a>
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="mx-auto max-w-2xl">
            <Button variant="ghost" size="sm" className="mb-2" onClick={() => router.push("/tenants")}>
                <ArrowStart className="size-4" aria-hidden="true" />
                {t("back")}
            </Button>
            <PageHeader title={t("title")} description={t("subtitle")} />

            <Card>
                <CardContent className="pt-6">
                    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
                        <h3 className="font-medium text-sm">{t("sectionShop")}</h3>
                        <Field
                            id="slug"
                            label={t("slug")}
                            hint={`${form.slug || "your-shop"}.${SHOP_SUFFIX}`}
                            error={errors.slug}
                        >
                            <Input
                                id="slug"
                                required
                                dir="ltr"
                                value={form.slug}
                                aria-invalid={Boolean(errors.slug)}
                                onChange={(e) => set("slug", e.target.value.toLowerCase())}
                                placeholder="aurora"
                            />
                        </Field>
                        <Field id="name" label={t("name")} error={errors.name}>
                            <Input
                                id="name"
                                required
                                value={form.name}
                                aria-invalid={Boolean(errors.name)}
                                onChange={(e) => set("name", e.target.value)}
                            />
                        </Field>
                        <div className="grid gap-4 sm:grid-cols-2">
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
                                    options={[
                                        { value: "IRR", label: t("currencyIrr") },
                                        { value: "IRT", label: t("currencyIrt") },
                                    ]}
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
                                <Input
                                    id="template"
                                    dir="ltr"
                                    value={form.template_key}
                                    onChange={(e) => set("template_key", e.target.value)}
                                    placeholder="default"
                                />
                            </Field>
                        </div>

                        <h3 className="mt-2 font-medium text-sm">{t("sectionOwner")}</h3>
                        <p className="-mt-2 text-muted-foreground text-xs">{t("ownerHint")}</p>
                        <div className="grid gap-4 sm:grid-cols-2">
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

                        {formError ? (
                            <p role="alert" className="text-danger text-sm">
                                {formError}
                            </p>
                        ) : null}

                        <Button type="submit" isLoading={provision.isPending} className="mt-1">
                            {t("submit")}
                        </Button>
                    </form>
                </CardContent>
            </Card>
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
    id: string;
    label: string;
    hint?: string;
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
                <span className="text-muted-foreground text-xs" dir="ltr">
                    {hint}
                </span>
            ) : null}
        </div>
    );
}
