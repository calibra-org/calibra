"use client";

import { MailCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { verifyEmail } from "#/actions/account-area";
import { Button, buttonClass } from "#/components/ui/button";
import { Notice } from "#/components/ui/misc";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/**
 * Confirms an emailed verification link. The token is consumed only on an explicit tap, never on
 * page load, so mail scanners and link previews that fetch the URL can't burn it.
 */
export function VerifyEmail({ token }: { token: string }) {
    const t = useTranslations("verifyEmail");
    const run = useActionRunner();
    const [pending, startTransition] = useTransition();
    const [result, setResult] = useState<{ ok: true; email: string } | { ok: false; error: string } | null>(null);

    const confirm = () =>
        startTransition(async () => {
            const res = await run(() => verifyEmail(token));
            setResult(res.ok ? { ok: true, email: res.data } : { ok: false, error: res.error });
        });

    if (result?.ok) {
        return (
            <Notice
                tone="success"
                title={t("success")}
                action={
                    <Link href={routes.account.profile.generate()} className={buttonClass("primary", "sm")}>
                        {t("toAccount")}
                    </Link>
                }
            >
                <span dir="ltr">{result.email}</span>
            </Notice>
        );
    }
    return (
        <div className="space-y-4 text-center">
            <span className="mx-auto grid size-16 place-items-center rounded-full bg-accent-soft text-accent-ink">
                <MailCheck aria-hidden="true" className="size-8" />
            </span>
            <p className="text-sm leading-7 text-muted-foreground">{t("body")}</p>
            {result && !result.ok ? <Notice tone="danger">{result.error}</Notice> : null}
            <Button onClick={confirm} loading={pending} disabled={!token} className="w-full">
                {t("confirm")}
            </Button>
        </div>
    );
}
