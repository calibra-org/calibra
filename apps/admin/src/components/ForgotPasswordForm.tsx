"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { forgotPasswordAction, type ForgotPasswordState } from "#/lib/forgot-password-action";

const initialState: ForgotPasswordState = { ok: false, error: null };

/** Email form that requests a reset link; the emailed link opens the existing `/reset-password` page. */
export function ForgotPasswordForm({ locale }: { locale: string }) {
    const t = useTranslations("ForgotPassword");
    const [state, formAction, pending] = useActionState(forgotPasswordAction, initialState);

    if (state.ok) {
        return <output className="block text-center text-ui text-success">{t("sent")}</output>;
    }

    return (
        <form action={formAction} className="flex flex-col gap-5">
            <input type="hidden" name="__locale" value={locale} />
            <div className="flex flex-col gap-1.5 text-ui">
                <Label htmlFor="forgot-email">{t("email")}</Label>
                <Input
                    id="forgot-email"
                    type="email"
                    dir="ltr"
                    name="email"
                    autoComplete="email"
                    required
                    aria-invalid={state.error !== null}
                />
            </div>
            {state.error !== null && (
                <p role="alert" className="text-danger text-ui">
                    {state.error}
                </p>
            )}
            <Button variant="primary" size="lg" type="submit" className="mt-1 w-full" disabled={pending}>
                {pending ? "…" : t("submit")}
            </Button>
        </form>
    );
}
