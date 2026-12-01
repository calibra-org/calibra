"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { loginAction } from "#/lib/auth-actions";

interface LoginFormProps {
    locale: string;
}

const initialState: { ok: boolean; error: string | null; redirectTo?: string; email?: string } = { ok: false, error: null };

/**
 * Operator sign-in form. Nothing is pre-filled; after a failed attempt React resets the form, so the
 * action echoes the submitted email back and it becomes the field's default.
 */
export function LoginForm({ locale }: LoginFormProps) {
    const t = useTranslations("Login");
    const [state, formAction, pending] = useActionState(loginAction, initialState);

    /**
     * Navigate on the **client** after a successful login. A full-document `assign` (not a soft
     * router push) guarantees the authenticated layout re-renders against the freshly-set session
     * cookie. See the `redirectTo` note on `loginAction`.
     */
    useEffect(() => {
        if (state.ok && state.redirectTo) window.location.assign(state.redirectTo);
    }, [state.ok, state.redirectTo]);

    return (
        <form action={formAction} className="flex flex-col gap-5">
            <input type="hidden" name="__locale" value={locale} />

            <div className="flex flex-col gap-1.5 text-sm">
                <Label htmlFor="login-email">{t("email")}</Label>
                <Input
                    id="login-email"
                    type="email"
                    name="email"
                    dir="ltr"
                    className="text-start"
                    autoComplete="email"
                    required
                    defaultValue={state.email}
                    aria-invalid={state.error !== null}
                />
            </div>

            <div className="flex flex-col gap-1.5 text-sm">
                <Label htmlFor="login-password">{t("password")}</Label>
                <Input
                    id="login-password"
                    type="password"
                    name="password"
                    dir="ltr"
                    className="text-start"
                    autoComplete="current-password"
                    required
                    aria-invalid={state.error !== null}
                />
            </div>

            {state.error !== null && (
                <p role="alert" className="text-danger text-sm">
                    {state.error}
                </p>
            )}

            <Button variant="primary" type="submit" className="mt-1" disabled={pending || state.ok}>
                {pending || state.ok ? "…" : t("submit")}
            </Button>

            <p className="text-center text-muted-foreground text-xs">{t("demoNotice")}</p>
        </form>
    );
}
