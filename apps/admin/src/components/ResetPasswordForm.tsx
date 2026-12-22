"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { resetPasswordAction, type ResetPasswordState } from "#/lib/reset-password-action";

const initialState: ResetPasswordState = { ok: false, error: null };

/**
 * New-password form for both the forgot-password and the owner-invite links. On success it does a
 * full browser navigation to the login page so the shop's `Host` (and thus the tenant) is kept.
 */
export function ResetPasswordForm({ locale, token }: { locale: string; token: string }) {
    const t = useTranslations("ResetPassword");
    const [state, formAction, pending] = useActionState(resetPasswordAction, initialState);
    /** A saved password keeps the button busy until the page has moved on. */
    const submitting = pending || state.ok;

    useEffect(() => {
        if (state.ok && state.redirectTo) window.location.assign(state.redirectTo);
    }, [state.ok, state.redirectTo]);

    return (
        <form action={formAction} className="flex flex-col gap-5">
            <input type="hidden" name="__locale" value={locale} />
            <input type="hidden" name="token" value={token} />

            <div className="flex flex-col gap-1.5 text-ui">
                <Label htmlFor="reset-password">{t("password")}</Label>
                <Input
                    id="reset-password"
                    type="password"
                    dir="ltr"
                    name="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    aria-invalid={state.error !== null}
                />
                <span className="text-muted-foreground text-meta">{t("passwordHint")}</span>
            </div>

            <div className="flex flex-col gap-1.5 text-ui">
                <Label htmlFor="reset-confirm">{t("confirm")}</Label>
                <Input
                    id="reset-confirm"
                    type="password"
                    dir="ltr"
                    name="confirm"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    aria-invalid={state.error !== null}
                />
            </div>

            {state.error !== null && (
                <p role="alert" className="text-danger text-ui">
                    {state.error}
                </p>
            )}
            {state.ok && <output className="text-success text-ui">{t("success")}</output>}

            <Button variant="primary" size="lg" type="submit" className="mt-1 w-full" disabled={submitting}>
                {submitting ? "…" : t("submit")}
            </Button>
        </form>
    );
}
