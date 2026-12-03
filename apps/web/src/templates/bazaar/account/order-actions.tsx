"use client";

import { FileText, RotateCcw, RotateCw, ShoppingCart, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { buyAgain, cancelOrder } from "#/actions/account-area";
import { payOrder } from "#/actions/checkout";
import { isSafeRedirect } from "#/lib/checkout-validation";
import { useCart } from "#/lib/client/use-cart";
import type { PaymentMethod } from "#/lib/data";
import { useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button, ButtonLink } from "../ui/button";
import { RadioGroup } from "../ui/controls";
import { Field, Textarea } from "../ui/field";
import { Notice } from "../ui/notice";
import { Sheet } from "../ui/sheet";
import { useToast } from "../ui/toast";

/**
 * The order's actions: invoice (printable page), buy again (adds what is still available and says
 * what was not), request a return (only while the API says it is eligible) and cancel (only while
 * unpaid — confirmed in a sheet with an optional reason, since it cannot be undone).
 */
export function OrderActions({
    orderId,
    canCancel,
    canReturn,
    hasInvoice,
    className,
}: {
    orderId: number;
    canCancel: boolean;
    canReturn: boolean;
    hasInvoice: boolean;
    className?: string;
}) {
    const t = useTranslations("orderActions");
    const tc = useTranslations("common");
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const { refetch } = useCart();
    const [confirming, setConfirming] = useState(false);
    const [reason, setReason] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [buying, startBuying] = useTransition();
    const [cancelling, startCancelling] = useTransition();

    const reorder = () =>
        startBuying(async () => {
            const res = await run(() => buyAgain(orderId));
            if (!res.ok) {
                toast({ tone: "error", title: res.error });
                return;
            }
            if (res.data.added === 0) {
                toast({ tone: "error", title: t("buyAgainNone") });
                return;
            }
            void refetch();
            const skipped = res.data.skipped.filter((name): name is string => !!name);
            toast({
                tone: "success",
                title: t("buyAgainDone", { count: res.data.added }),
                description: skipped.length > 0 ? t("buyAgainSkipped", { names: skipped.join("، ") }) : undefined,
                action: { label: t("viewCart"), onClick: () => router.push(routes.cart.generate()) },
            });
        });

    const cancel = () =>
        startCancelling(async () => {
            setError(null);
            const res = await run(() => cancelOrder(orderId, reason));
            if (res.ok) {
                setConfirming(false);
                toast({ tone: "success", title: t("cancelDone") });
                router.refresh();
            } else setError(res.error);
        });

    return (
        <div className={cn("flex flex-wrap gap-2 print:hidden", className)}>
            {hasInvoice ? (
                <ButtonLink
                    href={routes.account.orderInvoice.generate({ id: orderId })}
                    variant="outline"
                    size="sm"
                    iconStart={<FileText aria-hidden="true" className="size-4" />}
                >
                    {t("invoice")}
                </ButtonLink>
            ) : null}
            <Button
                variant="outline"
                size="sm"
                onClick={reorder}
                loading={buying}
                iconStart={<ShoppingCart aria-hidden="true" className="size-4" />}
            >
                {t("buyAgain")}
            </Button>
            {canReturn ? (
                <ButtonLink
                    href={routes.account.orderReturn.generate({ id: orderId })}
                    variant="secondary"
                    size="sm"
                    iconStart={<RotateCcw aria-hidden="true" className="size-4" />}
                >
                    {t("requestReturn")}
                </ButtonLink>
            ) : null}
            {canCancel ? (
                <Button
                    variant="danger-ghost"
                    size="sm"
                    onClick={() => setConfirming(true)}
                    iconStart={<XCircle aria-hidden="true" className="size-4" />}
                >
                    {t("cancel")}
                </Button>
            ) : null}
            <Sheet
                open={confirming}
                onOpenChange={setConfirming}
                title={t("cancelConfirmTitle")}
                footer={
                    <div className="flex gap-2">
                        <Button block variant="danger" onClick={cancel} loading={cancelling}>
                            {t("cancelConfirm")}
                        </Button>
                        <Button variant="ghost" onClick={() => setConfirming(false)} disabled={cancelling}>
                            {t("keepOrder")}
                        </Button>
                    </div>
                }
            >
                <div className="flex flex-col gap-4">
                    <p className="text-body leading-7 text-muted-foreground">{t("cancelConfirmBody")}</p>
                    <Field label={t("cancelReason")} htmlFor="cancel-reason" optional={tc("optional")}>
                        <Textarea id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
                    </Field>
                    {error ? <Notice tone="danger">{error}</Notice> : null}
                </div>
            </Sheet>
        </div>
    );
}

/**
 * Pay an unpaid order again with any enabled method (the guest-safe pay link needs only the order
 * key): method chips, then the PSP redirect or the success page for offline methods. One
 * idempotency key per visit, so a double tap replays the same attempt.
 */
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
    const [idempotencyKey] = useState(() => `retry-${orderKey.slice(0, 16)}-${Date.now()}`);

    if (methods.length === 0) return null;
    const pay = () =>
        startTransition(async () => {
            if (!methodId) return;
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
    return (
        <div className="flex flex-col gap-3">
            <p className="text-body font-bold text-foreground">{t("retryWith")}</p>
            <RadioGroup
                label={t("retryWith")}
                variant="cards"
                value={methodId ? String(methodId) : null}
                onValueChange={(value) => setMethodId(Number(value))}
                options={methods.map((m) => ({ value: String(m.id), label: m.name }))}
                className="sm:grid-cols-2"
            />
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <Button
                size="lg"
                block
                loading={pending}
                disabled={!methodId}
                onClick={pay}
                iconStart={<RotateCw aria-hidden="true" className="size-4.5" />}
                className="lg:w-auto"
            >
                {t("retryPayment")}
            </Button>
        </div>
    );
}
