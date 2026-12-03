"use client";

import { BellOff, CircleCheck, MailCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { verifyEmail } from "#/actions/account-area";
import { unsubscribeAlert } from "#/actions/alerts";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

import { Button, ButtonLink } from "../ui/button";
import { Notice } from "../ui/notice";

/**
 * Confirms an emailed verification link. The token is consumed only on an explicit tap, never on
 * page load, so mail scanners and link previews that fetch the URL cannot burn it.
 */
export function VerifyEmailAction({ token }: { token: string }) {
    const t = useTranslations("verifyEmail");
    const run = useActionRunner();
    const [pending, startTransition] = useTransition();
    const [result, setResult] = useState<{ ok: true; email: string } | { ok: false; error: string } | null>(null);
    if (result?.ok) {
        return (
            <div className="flex flex-col gap-4">
                <Notice tone="success" title={t("success")}>
                    <bdi dir="ltr">{result.email}</bdi>
                </Notice>
                <ButtonLink href={routes.account.profile.generate()} size="lg" block>
                    {t("toAccount")}
                </ButtonLink>
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-4">
            {result && !result.ok ? <Notice tone="danger">{result.error}</Notice> : null}
            <Button
                size="lg"
                block
                loading={pending}
                disabled={!token}
                iconStart={<MailCheck aria-hidden="true" className="size-5" />}
                onClick={() =>
                    startTransition(async () => {
                        const res = await run(() => verifyEmail(token));
                        setResult(res.ok ? { ok: true, email: res.data } : { ok: false, error: res.error });
                    })
                }
            >
                {t("confirm")}
            </Button>
        </div>
    );
}

/**
 * One-click unsubscribe from an alert message link. Asks for a click (mail clients prefetch URLs,
 * so the GET alone must not cancel anything) and then confirms with the product's name.
 */
export function UnsubscribeAction({ token }: { token: string }) {
    const t = useTranslations("alerts");
    const run = useActionRunner();
    const [done, setDone] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    if (done !== null) {
        return (
            <Notice tone="success" title={t("unsubscribed")} icon={CircleCheck}>
                {done}
            </Notice>
        );
    }
    return (
        <div className="flex flex-col gap-4">
            <Button
                size="lg"
                block
                loading={pending}
                iconStart={<BellOff aria-hidden="true" className="size-5" />}
                onClick={() =>
                    startTransition(async () => {
                        const result = await run(() => unsubscribeAlert(token));
                        if (result.ok) setDone(result.data.product?.name ?? "");
                        else setError(result.error);
                    })
                }
            >
                {t("unsubscribeConfirm")}
            </Button>
            {error ? <Notice tone="danger">{error}</Notice> : null}
        </div>
    );
}
