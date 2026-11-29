"use client";

import { cn } from "@calibra/shared";
import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { cancelReturn } from "#/actions/account-area";
import { Button } from "#/components/ui/button";
import { Badge, Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { RETURN_STATUS_TONE, returnProgress, type ReturnStatus } from "#/lib/account-orders";
import { useActionRunner } from "#/lib/use-action";

export function ReturnStatusBadge({ status }: { status: string }) {
    const t = useTranslations("returns");
    return <Badge tone={RETURN_STATUS_TONE[status as ReturnStatus] ?? "neutral"}>{t(`status.${status}`)}</Badge>;
}

/** requested → approved → received → refunded as a step bar; a rejected / withdrawn request ends after step one. */
export function ReturnSteps({ status }: { status: string }) {
    const t = useTranslations("returns");
    const { steps, reached, ended } = returnProgress(status as ReturnStatus);
    return (
        <ol className="grid grid-cols-4 gap-2">
            {steps.map((step, index) => {
                const done = index <= reached;
                const stopped = ended !== null && index === 1;
                return (
                    <li key={step} className="flex flex-col items-center gap-1.5 text-center">
                        <span
                            className={cn(
                                "grid size-8 place-items-center rounded-full border-2 text-xs font-bold",
                                stopped
                                    ? "border-danger bg-danger-soft text-danger-ink"
                                    : done
                                      ? "border-accent bg-accent text-accent-foreground"
                                      : "border-border-strong bg-surface text-muted-foreground",
                            )}
                        >
                            {stopped ? (
                                <X aria-hidden="true" className="size-4" />
                            ) : done ? (
                                <Check aria-hidden="true" className="size-4" />
                            ) : (
                                index + 1
                            )}
                        </span>
                        <span
                            className={cn("text-xs", done || stopped ? "font-semibold text-foreground" : "text-muted-foreground")}
                        >
                            {stopped ? t(`status.${ended}`) : t(`steps.${step}`)}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
}

/** Withdraw a request the shop hasn't decided on yet (inline confirm). */
export function CancelReturnButton({ returnId }: { returnId: number }) {
    const t = useTranslations("returns");
    const run = useActionRunner();
    const toast = useToast();
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const go = () =>
        startTransition(async () => {
            const res = await run(() => cancelReturn(returnId));
            if (res.ok) toast({ tone: "success", title: t("cancelled") });
            else setError(res.error);
        });
    if (!confirming) {
        return (
            <Button
                variant="ghost"
                size="sm"
                className="text-danger-ink hover:bg-danger-soft"
                onClick={() => setConfirming(true)}
            >
                {t("cancel")}
            </Button>
        );
    }
    return (
        <div className="space-y-2">
            <p className="text-sm text-foreground">{t("cancelConfirm")}</p>
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <div className="flex gap-2">
                <Button variant="danger" size="sm" onClick={go} loading={pending}>
                    {t("cancelYes")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={pending}>
                    {t("cancelNo")}
                </Button>
            </div>
        </div>
    );
}
