"use client";

import { cn } from "@calibra/shared";
import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";

import { payOrder } from "#/actions/checkout";
import { Button } from "#/components/ui/button";
import { Notice } from "#/components/ui/misc";
import { isSafeRedirect } from "#/lib/checkout-validation";
import type { PaymentMethod } from "#/lib/data";
import { useRouter } from "#/lib/i18n/navigation";
import { useActionRunner } from "#/lib/use-action";

/** Pay an unpaid order again with any enabled method (the guest-safe pay link needs only the order key). */
export function RetryPayment({ orderKey, methods }: { orderKey: string; methods: PaymentMethod[] }) {
    const t = useTranslations("result");
    const te = useTranslations("checkout.errors");
    const router = useRouter();
    const run = useActionRunner();
    const [methodId, setMethodId] = useState<number | null>(
        methods.find((m) => m.kind === "redirect")?.id ?? methods[0]?.id ?? null,
    );
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const key = useRef(`retry-${orderKey.slice(0, 16)}-${Date.now()}`);

    if (methods.length === 0) return null;
    return (
        <div className="space-y-3 text-start">
            <p className="text-sm font-semibold text-foreground">{t("retryWith")}</p>
            <div className="flex flex-wrap gap-2">
                {methods.map((m) => (
                    <button
                        key={m.id}
                        type="button"
                        aria-pressed={m.id === methodId}
                        onClick={() => setMethodId(m.id)}
                        className={cn(
                            "rounded-lg border px-3.5 py-2 text-sm font-semibold transition",
                            m.id === methodId
                                ? "border-accent-ink bg-accent-soft text-accent-ink ring-1 ring-accent-ink"
                                : "border-border-strong text-foreground hover:border-foreground/40",
                        )}
                    >
                        {m.name}
                    </button>
                ))}
            </div>
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <Button
                size="lg"
                className="w-full"
                loading={pending}
                disabled={!methodId}
                onClick={() =>
                    startTransition(async () => {
                        if (!methodId) return;
                        const result = await run(() =>
                            payOrder({ orderKey, paymentGatewayId: methodId, idempotencyKey: key.current }),
                        );
                        if (!result.ok) return setError(result.error);
                        if (result.data.redirectUrl) {
                            if (!isSafeRedirect(result.data.redirectUrl)) return setError(te("redirectFailed"));
                            window.location.assign(result.data.redirectUrl);
                        } else router.replace(`/checkout/success?order_number=${result.data.orderNumber}&order_key=${orderKey}`);
                    })
                }
            >
                {!pending ? <RotateCw aria-hidden="true" className="size-4.5" /> : null}
                {t("retryPayment")}
            </Button>
        </div>
    );
}
