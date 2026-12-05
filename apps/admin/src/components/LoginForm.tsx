"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { loginAction } from "#/lib/auth-actions";

import { PhoneLoginForm } from "./PhoneLoginForm";

export type LoginMethod = "mobile" | "email";

interface LoginFormProps {
    locale: string;
    /** The tab shown first: `mobile` after a signup handoff that could not sign the owner in. */
    defaultMethod?: LoginMethod;
    /**
     * Offer the mobile tab at all (`ADMIN_PHONE_LOGIN`, off until SMS delivery is set up). Without
     * it the card is the email form alone, as before mobile sign-in existed.
     */
    phoneLogin?: boolean;
}

const initialState: { ok: boolean; error: string | null; redirectTo?: string } = { ok: false, error: null };

/** Seed-admin credentials pre-filled only in local dev, so production never ships them in the page. */
const DEV_PREFILL =
    process.env.NODE_ENV === "development" ? { email: "admin@bulk.raayti.dev", password: "Passw0rd1!" } : undefined;

/**
 * The admin's sign-in card body: a mobile tab (phone + one-time code, owners only) and an email tab
 * (email + password), or the email form alone while phone login is off. Each tab is its own form
 * and server action.
 */
export function LoginForm({ locale, defaultMethod = "email", phoneLogin = false }: LoginFormProps) {
    const t = useTranslations("Login");
    if (!phoneLogin) return <EmailLoginForm locale={locale} />;
    return (
        <Tabs defaultValue={defaultMethod}>
            <TabsList className="w-full" aria-label={t("methodLabel")}>
                <TabsTrigger value="mobile" className="flex-1">
                    {t("tabMobile")}
                </TabsTrigger>
                <TabsTrigger value="email" className="flex-1">
                    {t("tabEmail")}
                </TabsTrigger>
            </TabsList>
            <TabsContent value="mobile">
                <PhoneLoginForm locale={locale} />
            </TabsContent>
            <TabsContent value="email">
                <EmailLoginForm locale={locale} />
            </TabsContent>
        </Tabs>
    );
}

function EmailLoginForm({ locale }: { locale: string }) {
    const t = useTranslations("Login");
    const [state, formAction, pending] = useActionState(loginAction, initialState);

    /**
     * Navigate on the **client** after a successful login. A server-action `redirect()` would make
     * Next sub-render the destination through its own loopback origin, dropping the tenant subdomain
     * and flashing the "unknown shop" page; a real browser navigation keeps the shop's `Host`. A
     * full-document `assign` (not a soft router push) guarantees the authenticated layout re-renders
     * against the freshly-set session cookie.
     */
    useEffect(() => {
        if (state.ok && state.redirectTo) window.location.assign(state.redirectTo);
    }, [state.ok, state.redirectTo]);

    return (
        <form action={formAction} className="flex flex-col gap-5">
            <input type="hidden" name="__locale" value={locale} />

            <div className="flex flex-col gap-1.5 text-ui">
                <Label htmlFor="login-email">{t("email")}</Label>
                <Input
                    id="login-email"
                    type="email"
                    dir="ltr"
                    name="email"
                    autoComplete="email"
                    required
                    defaultValue={DEV_PREFILL?.email}
                    aria-invalid={state.error !== null}
                />
            </div>

            <div className="flex flex-col gap-1.5 text-ui">
                <Label htmlFor="login-password">{t("password")}</Label>
                <Input
                    id="login-password"
                    type="password"
                    dir="ltr"
                    name="password"
                    autoComplete="current-password"
                    required
                    defaultValue={DEV_PREFILL?.password}
                    aria-invalid={state.error !== null}
                />
            </div>

            {state.error !== null && (
                <p role="alert" className="text-danger text-ui">
                    {state.error}
                </p>
            )}

            <Button variant="primary" size="lg" type="submit" className="mt-1 w-full" disabled={pending || state.ok}>
                {pending || state.ok ? "…" : t("submit")}
            </Button>
        </form>
    );
}
