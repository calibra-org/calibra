"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { payOrder } from "#/actions/checkout";
import { isSafeRedirect } from "#/lib/checkout-validation";
import type { PaymentMethod } from "#/lib/data";
import { useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/**
 * Pay an unpaid order again (the guest-safe pay link needs only the order key), shared by every
 * template's failed-payment page. Preselects the first redirect gateway; `pay()` opens the PSP
 * (safe URLs only) or lands on the success page for an offline method. One idempotency key per
 * page visit, so a double tap opens one payment.
 */
export function usePayAgain(orderKey: string, methods: PaymentMethod[]) {
    const te = useTranslations("checkout.errors");
    const router = useRouter();
    const run = useActionRunner();
    const [methodId, setMethodId] = useState<number | null>(
        methods.find((m) => m.kind === "redirect")?.id ?? methods[0]?.id ?? null,
    );
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const [idempotencyKey] = useState(() => `retry-${orderKey.slice(0, 16)}-${Date.now()}`);

    const pay = () =>
        startTransition(async () => {
            if (!methodId) return;
            setError(null);
            const result = await run(() => payOrder({ orderKey, paymentGatewayId: methodId, idempotencyKey }));
            if (!result.ok) return setError(result.error);
            if (result.data.redirectUrl) {
                if (!isSafeRedirect(result.data.redirectUrl)) return setError(te("redirectFailed"));
                window.location.assign(result.data.redirectUrl);
            } else
                router.replace(
                    routes.checkout.success.generate(undefined, { order_number: result.data.orderNumber, order_key: orderKey }),
                );
        });

    return { methodId, setMethodId, error, pending, pay };
}
