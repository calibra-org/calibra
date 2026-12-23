"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { type ReactNode, useActionState, useEffect } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { loginAction } from "#/lib/auth-actions";

/** Loaded only when phone login is on, so the default login page ships the email form alone. */
const LoginMethodTabs = dynamic(() => import("./LoginMethodTabs").then((module) => module.LoginMethodTabs));

export type LoginMethod = "mobile" | "email";

interface LoginFormProps {
    locale: string;
    /** Where to go once signed in: a sanitized `next`, else `/` (the resolver). */
    next?: string;
    /** Pre-filled email (the invited address when signing in to accept an invitation). */
    email?: string;
    /** The tab shown first when both are offered; `email` when an invitation already names the address. */
    defaultMethod?: LoginMethod;
    /**
     * Offer the mobile tab at all (on unless `ADMIN_PHONE_LOGIN=false`). Without
     * it the card is the email form alone, as before mobile sign-in existed.
     */
    phoneLogin?: boolean;
    /** The "forgot your password?" link, under the email form only: a texted code has no password to forget. */
    forgotPassword?: ReactNode;
}

const initialState: { ok: boolean; error: string | null; redirectTo?: string } = { ok: false, error: null };

/**
 * The shared dev account (owner of aurora, admin of mehr, staff of kasra) pre-filled only in local
 * dev, so production never ships it in the page.
 */
const DEV_PREFILL = process.env.NODE_ENV === "development" ? { email: "team@raayti.dev", password: "Passw0rd1!" } : undefined;

/**
 * The admin's sign-in card body: a mobile tab (phone + one-time code) and an email tab
 * (email + password), or the email form alone while phone login is off. Each tab is its own form
 * and server action.
 */
export function LoginForm({
    locale,
    next = "/",
    email,
    defaultMethod = "mobile",
    phoneLogin = false,
    forgotPassword,
}: LoginFormProps) {
    const emailForm = <EmailLoginForm locale={locale} next={next} email={email} forgotPassword={forgotPassword} />;
    if (!phoneLogin) return emailForm;
    return <LoginMethodTabs locale={locale} next={next} defaultMethod={defaultMethod} emailForm={emailForm} />;
}

function EmailLoginForm({
    locale,
    next,
    email,
    forgotPassword,
}: Pick<LoginFormProps, "email" | "forgotPassword"> & { locale: string; next: string }) {
    const t = useTranslations("Login");
    const [state, formAction, pending] = useActionState(loginAction, initialState);
    /** A successful sign-in keeps the button busy until the page has moved on. */
    const submitting = pending || state.ok;

    /**
     * Navigate on the **client** after a successful login: a full-document `assign` (not a soft
     * router push) guarantees the shop shell re-renders against the freshly-set session cookie, with
     * no React state of the signed-out page carried over.
     */
    useEffect(() => {
        if (state.ok && state.redirectTo) window.location.assign(state.redirectTo);
    }, [state.ok, state.redirectTo]);

    return (
        <form action={formAction} className="flex flex-col gap-5">
            <input type="hidden" name="__locale" value={locale} />
            <input type="hidden" name="next" value={next} />

            <div className="flex flex-col gap-1.5 text-ui">
                <Label htmlFor="login-email">{t("email")}</Label>
                <Input
                    id="login-email"
                    type="email"
                    dir="ltr"
                    name="email"
                    autoComplete="email"
                    required
                    defaultValue={email ?? DEV_PREFILL?.email}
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

            <Button variant="primary" size="lg" type="submit" className="mt-1 w-full" isLoading={submitting}>
                {t("submit")}
            </Button>
            {forgotPassword}
        </form>
    );
}
