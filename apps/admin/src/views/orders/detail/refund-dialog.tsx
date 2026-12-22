"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { Field } from "#/components/record/field";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import {
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogRoot,
    DialogTitle,
} from "#/components/ui/dialog";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { providerName } from "#/components/ui/provider-logo";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { runWithToast } from "#/lib/mutation-toast";
import { useCreateRefund, useOrderRefunds } from "#/lib/queries/orders";
import { useOrderPaymentAttempts } from "#/lib/queries/payments";
import type { AdminOrder } from "#/lib/types";
import { cn } from "#/lib/utils";

import { paymentKind } from "../shared/order-actions";

import { fullRefundDraft, type RefundDraft, refundableLines, refundPlan } from "./refund-plan";

interface RefundDialogProps {
    order: AdminOrder;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** What is still refundable (grand total minus prior refunds), minor units. */
    refundable: number;
    /** «لغو و بازگشت وجه…»: every line picked with restock, the whole remainder refunded. */
    full?: boolean;
}

/**
 * The refund dialog (`docs/detail-pages.md` §3.3 (5)): per-line quantities capped at what is left,
 * an extra amount, the running total capped at «قابل بازگشت», restock, a reason and where the money
 * goes. It always sends an explicit amount (and the lines when any are picked); amounts are in the
 * shop's display currency.
 */
export function RefundDialog({ order, open, onOpenChange, refundable, full = false }: RefundDialogProps) {
    const t = useTranslations("Orders.record.refundDialog");
    const locale = useLocale() as Locale;
    const { data: refundsData } = useOrderRefunds(order.id);
    const { data: attempts = [] } = useOrderPaymentAttempts(order.id);
    const create = useCreateRefund();
    const ids = { extra: useId(), reason: useId(), restock: useId(), line: useId() };

    const lines = useMemo(() => refundableLines(order.lineItems, refundsData?.data ?? []), [order.lineItems, refundsData]);
    const [draft, setDraft] = useState<RefundDraft>(() =>
        full ? fullRefundDraft(lines, refundable) : { quantities: {}, extra: 0, restock: true, reason: "" },
    );
    const [restockTouched, setRestockTouched] = useState(false);
    const plan = refundPlan(lines, draft, refundable);
    const anyLine = Object.values(draft.quantities).some((quantity) => quantity > 0);

    const kind = paymentKind(order.paymentMethodCode);
    const verified = attempts.find((attempt) => attempt.status === "verified" || attempt.status === "refunded");
    const gateway = providerName(order.paymentMethodCode, locale) ?? order.paymentMethodTitle[locale] ?? "";
    const destination =
        kind !== "online"
            ? t("destinationManual")
            : verified?.card_pan_masked
              ? t("destinationCard", { card: verified.card_pan_masked.slice(-4), gateway })
              : t("destinationGateway", { gateway });

    const setQuantity = (lineId: number, quantity: number) =>
        setDraft((current) => {
            const quantities = { ...current.quantities, [lineId]: quantity };
            const picked = Object.values(quantities).some((value) => value > 0);
            return { ...current, quantities, fixedTotal: undefined, restock: restockTouched ? current.restock : picked };
        });

    const submit = () => {
        if (plan.request === null) return;
        const body = plan.request;
        void runWithToast(
            () => create.mutateAsync({ order_id: order.id, ...body }),
            { success: t("done"), error: t("failed") },
            { rethrow: true },
        ).then(
            () => onOpenChange(false),
            () => undefined,
        );
    };

    const number = formatOrderNumber(order.orderNumber, locale);
    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent size="lg">
                <DialogHeader>
                    <DialogTitle>{full ? t("fullTitle", { number }) : t("title", { number })}</DialogTitle>
                    <DialogDescription>
                        {full ? t("fullHint") : t("refundable", { amount: formatMoney(refundable, locale) })}
                    </DialogDescription>
                </DialogHeader>
                <DialogBody>
                    <div className="flex flex-col gap-4">
                        <fieldset className="flex min-w-0 flex-col gap-2">
                            <legend className="mb-1.5 font-medium text-foreground text-ui">{t("lines")}</legend>
                            <ul className="flex flex-col divide-y divide-border-subtle rounded-md bg-inset px-3">
                                {order.lineItems.map((line) => {
                                    const refundableLine = lines.find((row) => row.id === line.id);
                                    const remaining = refundableLine?.remaining ?? 0;
                                    const id = `${ids.line}-${line.id}`;
                                    return (
                                        <li key={line.id} className="flex items-center gap-3 py-2" data-testid="refund-line">
                                            <label htmlFor={id} className="flex min-w-0 flex-1 flex-col">
                                                <span className="truncate text-foreground text-ui">
                                                    {line.name[locale] || line.name.fa}
                                                </span>
                                                <span className="text-meta text-muted-foreground">
                                                    {[
                                                        line.variantLabel,
                                                        t("unitPrice", {
                                                            amount: formatMoney(refundableLine?.unit ?? 0, locale),
                                                        }),
                                                    ]
                                                        .filter(Boolean)
                                                        .join(" · ")}
                                                </span>
                                            </label>
                                            <NumberField
                                                id={id}
                                                value={draft.quantities[line.id] ?? 0}
                                                min={0}
                                                max={remaining}
                                                disabled={remaining === 0}
                                                onValueChange={(next) => setQuantity(line.id, Math.min(remaining, next ?? 0))}
                                                className="w-24 shrink-0"
                                            />
                                            <span className="w-14 shrink-0 text-meta text-muted-foreground tabular-nums">
                                                {t("of", { count: formatNumber(remaining, locale) })}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        </fieldset>
                        <Field label={t("extra")} htmlFor={ids.extra} hint={t("extraHint")}>
                            <MoneyInput
                                id={ids.extra}
                                valueMinor={draft.extra === 0 ? null : draft.extra}
                                nullable
                                onChangeMinor={(next) =>
                                    setDraft((current) => ({ ...current, extra: next ?? 0, fixedTotal: undefined }))
                                }
                            />
                        </Field>
                        <SettingRow
                            htmlFor={ids.restock}
                            label={t("restock")}
                            hint={anyLine ? t("restockHint") : t("restockNeedsLines")}
                            control={
                                <Switch
                                    id={ids.restock}
                                    checked={anyLine && draft.restock}
                                    disabled={!anyLine}
                                    aria-describedby={`${ids.restock}-hint`}
                                    onCheckedChange={(next) => {
                                        setRestockTouched(true);
                                        setDraft((current) => ({ ...current, restock: next }));
                                    }}
                                />
                            }
                        />
                        <Field label={t("reason")} htmlFor={ids.reason}>
                            <Textarea
                                id={ids.reason}
                                rows={2}
                                value={draft.reason}
                                onChange={(event) => setDraft((current) => ({ ...current, reason: event.target.value }))}
                            />
                        </Field>
                        <div className="flex flex-col gap-1 rounded-md bg-inset px-3 py-2.5">
                            <div className="flex items-baseline justify-between gap-3">
                                <span className="text-muted-foreground text-ui">{t("total")}</span>
                                <span
                                    className={cn("font-semibold text-body tabular-nums", plan.overCap && "text-danger")}
                                    data-testid="refund-total"
                                >
                                    {formatMoney(plan.total, locale)}
                                </span>
                            </div>
                            <p className={cn("text-meta", plan.overCap ? "text-danger" : "text-muted-foreground")}>
                                {plan.overCap
                                    ? t("overCap", { amount: formatMoney(refundable, locale) })
                                    : t("refundable", { amount: formatMoney(refundable, locale) })}
                            </p>
                            <p className="text-meta text-muted-foreground">{destination}</p>
                        </div>
                    </div>
                </DialogBody>
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        tone="danger"
                        disabledReason={
                            plan.empty
                                ? t("needAmount")
                                : plan.overCap
                                  ? t("overCap", { amount: formatMoney(refundable, locale) })
                                  : undefined
                        }
                        isLoading={create.isPending}
                        onClick={submit}
                        data-testid="refund-submit"
                    >
                        {plan.empty ? t("nothing") : t("submit", { amount: formatMoney(plan.total, locale) })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </DialogRoot>
    );
}
