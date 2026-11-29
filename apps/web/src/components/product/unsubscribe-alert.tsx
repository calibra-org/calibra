"use client";

import { BellOff, CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { unsubscribeAlert } from "#/actions/alerts";
import { Button } from "#/components/ui/button";
import { Notice } from "#/components/ui/misc";
import { useActionRunner } from "#/lib/use-action";

/**
 * One-click unsubscribe from an alert message link. Asks for a click (link scanners in mail clients
 * prefetch URLs, so the GET alone must not cancel anything) and then confirms.
 */
export function UnsubscribeAlert({ token }: { token: string }) {
    const t = useTranslations("alerts");
    const run = useActionRunner();
    const [done, setDone] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    if (done !== null) {
        return (
            <Notice tone="success" title={t("unsubscribed")}>
                <span className="inline-flex items-center gap-1.5">
                    <CircleCheck aria-hidden="true" className="size-4" />
                    {done}
                </span>
            </Notice>
        );
    }
    return (
        <div className="space-y-4">
            <Button
                size="lg"
                className="w-full"
                loading={pending}
                onClick={() =>
                    startTransition(async () => {
                        const result = await run(() => unsubscribeAlert(token));
                        if (result.ok) setDone(result.data.product?.name ?? "");
                        else setError(result.error);
                    })
                }
            >
                <BellOff aria-hidden="true" className="size-5" />
                {t("unsubscribeConfirm")}
            </Button>
            {error ? <Notice tone="danger">{error}</Notice> : null}
        </div>
    );
}
