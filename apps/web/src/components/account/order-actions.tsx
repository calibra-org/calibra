"use client";

import { FileText, RotateCcw, ShoppingCart, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { buyAgain, cancelOrder } from "#/actions/account-area";
import { Button, buttonClass } from "#/components/ui/button";
import { Field, Textarea } from "#/components/ui/field";
import { Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/**
 * The order page's action bar: invoice (printable page), buy again (adds what's still available to
 * the cart and says what wasn't), request a return (only while eligible), and cancel (only while the
 * order is unpaid — with an inline confirmation, since it can't be undone).
 */
export function OrderActions({
    orderId,
    canCancel,
    canReturn,
    hasInvoice,
}: {
    orderId: number;
    canCancel: boolean;
    canReturn: boolean;
    hasInvoice: boolean;
}) {
    const t = useTranslations("orderActions");
    const tc = useTranslations("common");
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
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
            const skipped = res.data.skipped.filter((name): name is string => !!name);
            if (res.data.added === 0) {
                toast({ tone: "error", title: t("buyAgainNone") });
                return;
            }
            toast({
                tone: "success",
                title: t("buyAgainDone", { count: res.data.added }),
                body: skipped.length > 0 ? t("buyAgainSkipped", { names: skipped.join("، ") }) : undefined,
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
            } else {
                setError(res.error);
            }
        });

    return (
        <div className="space-y-3 print:hidden">
            <div className="flex flex-wrap gap-2">
                {hasInvoice ? (
                    <Link href={routes.account.orderInvoice.generate({ id: orderId })} className={buttonClass("outline", "sm")}>
                        <FileText aria-hidden="true" className="size-4" />
                        {t("invoice")}
                    </Link>
                ) : null}
                <Button variant="outline" size="sm" onClick={reorder} loading={buying}>
                    <ShoppingCart aria-hidden="true" className="size-4" />
                    {t("buyAgain")}
                </Button>
                {canReturn ? (
                    <Link href={routes.account.orderReturn.generate({ id: orderId })} className={buttonClass("soft", "sm")}>
                        <RotateCcw aria-hidden="true" className="size-4" />
                        {t("requestReturn")}
                    </Link>
                ) : null}
                {canCancel && !confirming ? (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirming(true)}
                        className="text-danger-ink hover:bg-danger-soft"
                    >
                        <XCircle aria-hidden="true" className="size-4" />
                        {t("cancel")}
                    </Button>
                ) : null}
            </div>
            {confirming ? (
                <div className="space-y-3 rounded-xl border border-danger/30 bg-danger-soft/50 p-4">
                    <p className="text-sm font-bold text-foreground">{t("cancelConfirmTitle")}</p>
                    <p className="text-sm text-muted-foreground">{t("cancelConfirmBody")}</p>
                    <Field label={t("cancelReason")} htmlFor="cancel-reason" optionalLabel={tc("optional")}>
                        <Textarea
                            id="cancel-reason"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            maxLength={500}
                            className="min-h-20"
                        />
                    </Field>
                    {error ? <Notice tone="danger">{error}</Notice> : null}
                    <div className="flex gap-2">
                        <Button variant="danger" size="sm" onClick={cancel} loading={cancelling}>
                            {t("cancelConfirm")}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={cancelling}>
                            {t("keepOrder")}
                        </Button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
