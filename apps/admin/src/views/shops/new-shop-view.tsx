"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Check, Phone } from "#/icons";
import { createShopAction, type CreateShopState } from "#/lib/account-actions";
import { AccountLink } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";
import { ContactChange } from "#/views/profile/contact-change";

import { suggestShopSlug } from "./slug";

interface NewShopViewProps {
    locale: string;
    meter: { used: number; max: number };
    phoneVerified: boolean;
    /** The account's current mobile number, prefilled so an unverified one is verified in place. */
    phone: string | null;
}

const INITIAL: CreateShopState = { ok: false, error: null };

/** API and local error codes this form explains; anything else reads as a generic failure. */
const KNOWN_ERRORS = new Set([
    "name_required",
    "slug_invalid",
    "E_SLUG_TAKEN",
    "E_SLUG_RESERVED",
    "E_SLUG_BLOCKED",
    "E_SLUG_INVALID",
    "E_SHOP_LIMIT_REACHED",
    "E_TOO_MANY_REQUESTS",
]);

/**
 * Creating a shop from the account (`/shops/new`). Two steps: a verified mobile number (the API's
 * `E_PHONE_VERIFICATION_REQUIRED`, asked up front so nobody types a shop name for nothing), then the
 * name and the address. The account's creation quota (shops it created against its cap, not the shops it
 * belongs to) shows under the title; at the cap the form is off with the
 * reason. Success lands in the new shop's dashboard with a full load.
 */
export function NewShopView({ locale, meter, phoneVerified, phone }: NewShopViewProps) {
    const t = useTranslations("NewShop");
    const [verified, setVerified] = useState(phoneVerified);
    const [state, action, pending] = useActionState(createShopAction, INITIAL);
    const [name, setName] = useState("");
    const [slug, setSlug] = useState("");
    const [slugEdited, setSlugEdited] = useState(false);
    const atCap = meter.max > 0 && meter.used >= meter.max;
    const needsPhone = !verified || state.error === "E_PHONE_VERIFICATION_REQUIRED";

    useEffect(() => {
        if (state.ok && state.redirectTo) window.location.assign(state.redirectTo);
    }, [state]);

    const errorText = (): string | null => {
        if (state.error === null || state.error === "E_PHONE_VERIFICATION_REQUIRED") return null;
        if (state.error === "E_SHOP_LIMIT_REACHED")
            return t("errors.E_SHOP_LIMIT_REACHED", { max: state.meta?.max ?? meter.max });
        return KNOWN_ERRORS.has(state.error) ? t(`errors.${state.error}`) : t("errors.failed");
    };
    const error = errorText();
    const slugError = state.field === "slug" || state.error?.startsWith("E_SLUG_") || state.error === "slug_invalid";

    return (
        <section className="mx-auto flex w-full max-w-xl flex-col gap-6">
            <PageHeader
                title={t("title")}
                subtitle={t("meter", { used: meter.used, max: meter.max })}
                back={{ href: accountRoutes.shops.generate(), label: t("back") }}
            />

            {atCap ? (
                <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                    <p className="text-body">{t("capReached", { max: meter.max })}</p>
                    <Button size="sm" className="self-start" render={<AccountLink href={accountRoutes.shops.generate()} />}>
                        {t("back")}
                    </Button>
                </div>
            ) : (
                <ol className="flex flex-col gap-4">
                    <li className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                        <div className="flex items-center gap-2">
                            <span className="grid size-6 place-items-center rounded-full bg-muted text-meta" aria-hidden="true">
                                {needsPhone ? <Phone className="size-3.5" /> : <Check className="size-3.5" />}
                            </span>
                            <h2 className="font-semibold text-body">{t("phone.title")}</h2>
                        </div>
                        {needsPhone ? (
                            <>
                                <p className="text-muted-foreground text-ui">{t("phone.description")}</p>
                                <ContactChange
                                    kind="phone"
                                    current={phone}
                                    onDone={(account) => setVerified(account.phone_verified)}
                                />
                            </>
                        ) : (
                            <p className="text-muted-foreground text-ui">{t("phone.done")}</p>
                        )}
                    </li>
                    <li className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                        <h2 className="font-semibold text-body">{t("details.title")}</h2>
                        <form action={action} className="grid gap-4" noValidate>
                            <input type="hidden" name="__locale" value={locale} />
                            <fieldset disabled={needsPhone || pending} className="grid gap-4">
                                <div className="grid gap-2">
                                    <Label htmlFor="new-shop-name">{t("details.name")}</Label>
                                    <Input
                                        id="new-shop-name"
                                        name="name"
                                        value={name}
                                        maxLength={120}
                                        aria-invalid={state.field === "name"}
                                        onChange={(event) => {
                                            setName(event.target.value);
                                            if (!slugEdited) setSlug(suggestShopSlug(event.target.value));
                                        }}
                                    />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="new-shop-slug">{t("details.slug")}</Label>
                                    <Input
                                        id="new-shop-slug"
                                        name="slug"
                                        dir="ltr"
                                        value={slug}
                                        maxLength={40}
                                        autoCapitalize="none"
                                        spellCheck={false}
                                        aria-invalid={slugError}
                                        aria-describedby="new-shop-slug-hint"
                                        onChange={(event) => {
                                            setSlugEdited(true);
                                            setSlug(event.target.value.toLowerCase());
                                        }}
                                    />
                                    <p id="new-shop-slug-hint" className="text-muted-foreground text-meta">
                                        {t("details.slugHint")}
                                    </p>
                                </div>
                                {error !== null && <p className="text-danger text-ui">{error}</p>}
                                <Button type="submit" variant="primary" className="justify-self-start" isLoading={pending}>
                                    {t("details.submit")}
                                </Button>
                            </fieldset>
                        </form>
                    </li>
                </ol>
            )}
        </section>
    );
}
