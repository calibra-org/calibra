"use client";

import { Check, Copy, RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useAutoRefresh } from "#/lib/client/use-auto-refresh";
import { usePayAgain } from "#/lib/client/use-pay-again";
import type { PaymentMethod } from "#/lib/data";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button } from "../ui/button";
import { Notice } from "../ui/notice";
import { Spinner } from "../ui/spinner";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

import { ORDER_NUMBER_BOX, ORDER_NUMBER_ICON, ORDER_NUMBER_TEXT } from "./frame";
import { PaymentMethods } from "./payment-methods";

/**
 * The order number as a big, copyable token: tapping it copies the raw (Latin-digit) number and
 * confirms with a toast, the icon flipping to a check for a moment. Shown digits follow the locale.
 */
export function OrderNumberCopy({ value, shown }: { value: string; shown: string }) {
    const t = useTranslations("bazaar.checkout.result");
    const toast = useToast();
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            toast({ tone: "success", title: t("copied"), timeout: 2500 });
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopied(false);
        }
    };
    return (
        <button
            type="button"
            onClick={copy}
            aria-label={`${t("copy")}: ${shown}`}
            className={cn("group transition-colors hover:border-accent-ink", ORDER_NUMBER_BOX, FOCUS_RING)}
        >
            <span className="flex flex-col items-start">
                <span className="text-caption text-muted-foreground">{t("orderNumber")}</span>
                <span data-testid="order-number" className={ORDER_NUMBER_TEXT}>
                    {shown}
                </span>
            </span>
            <span
                aria-hidden="true"
                className={cn(
                    "transition-colors",
                    ORDER_NUMBER_ICON,
                    copied ? "bg-success-soft text-success-ink" : "bg-surface text-muted-foreground group-hover:text-accent-ink",
                )}
            >
                {copied ? <Check className="size-4" strokeWidth={3} /> : <Copy className="size-4" />}
            </span>
        </button>
    );
}

/**
 * Pay an unpaid order again with the shared pay-again hook: the payment methods as the same cards
 * checkout uses, an inline refusal, and the full-width pay button.
 */
export function RetryPaymentPanel({ orderKey, methods }: { orderKey: string; methods: PaymentMethod[] }) {
    const t = useTranslations("result");
    const { methodId, setMethodId, error, pending, pay } = usePayAgain(orderKey, methods);
    if (methods.length === 0) return null;
    return (
        <div className="space-y-3 text-start">
            <p className="text-body font-bold text-foreground">{t("retryWith")}</p>
            <PaymentMethods methods={methods} value={methodId} onValueChange={setMethodId} />
            {error ? (
                <Notice tone="danger" live>
                    {error}
                </Notice>
            ) : null}
            <Button
                size="lg"
                block
                loading={pending}
                disabled={!methodId}
                onClick={pay}
                iconStart={<RotateCw aria-hidden="true" className="size-4.5" />}
            >
                {t("retryPayment")}
            </Button>
        </div>
    );
}

/** Re-checks the order from the server on its own while the bank settles, with a quiet status line. */
export function AutoRecheck({ seconds, times }: { seconds: number; times: number }) {
    const t = useTranslations("result");
    const checking = useAutoRefresh(seconds, times);
    if (!checking) return null;
    return (
        <output className="flex items-center justify-center gap-2 text-caption text-muted-foreground">
            <Spinner className="size-3.5" />
            {t("autoChecking")}
        </output>
    );
}
