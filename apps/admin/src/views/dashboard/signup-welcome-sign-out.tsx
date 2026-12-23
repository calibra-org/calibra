"use client";

import { useLocale } from "next-intl";
import { useTransition } from "react";

import { Button } from "#/components/ui/button";
import { logoutAction } from "#/lib/auth-actions";

/**
 * The first visit's one-tap way out: someone who lands in a shop that is not theirs signs out
 * here instead of hunting for the avatar menu. Same action and client-side navigation as the account
 * menu's sign-out (see the `redirectTo` note on `loginAction`).
 */
export function SignupWelcomeSignOut({ label }: { label: string }) {
    const locale = useLocale();
    const [pending, startSignOut] = useTransition();
    return (
        <Button
            variant="link"
            size="sm"
            type="button"
            className="px-0"
            disabled={pending}
            onClick={() =>
                startSignOut(async () => {
                    const { redirectTo } = await logoutAction(locale);
                    window.location.assign(redirectTo);
                })
            }
        >
            {label}
        </Button>
    );
}
