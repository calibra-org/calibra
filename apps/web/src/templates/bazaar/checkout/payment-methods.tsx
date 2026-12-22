"use client";

import { Banknote, CreditCard, FlaskConical, Landmark, type LucideIcon, Wallet } from "lucide-react";
import { useTranslations } from "next-intl";
import { createElement } from "react";

import type { PaymentMethod } from "#/lib/data";
import { cn } from "#/templates/bazaar/lib/cn";

import { Badge } from "../ui/badge";
import { RadioGroup } from "../ui/controls";

/** The icon a payment method is shown with (gateways have no logo in the API yet: a generic glyph per kind). */
export function paymentIcon(method: Pick<PaymentMethod, "code" | "kind" | "test_mode">): LucideIcon {
    if (method.code === "cod") return Banknote;
    if (method.code === "bank_transfer") return Landmark;
    if (method.kind === "redirect") return method.test_mode ? FlaskConical : CreditCard;
    return Wallet;
}

/** A square icon tile for a payment method (summary rows, result pages). */
export function PaymentIconTile({ method, className }: { method: PaymentMethod; className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid size-10 shrink-0 place-items-center rounded-card border border-divider bg-muted text-accent-ink",
                className,
            )}
        >
            {createElement(paymentIcon(method), { className: "size-5", strokeWidth: 1.8 })}
        </span>
    );
}

/**
 * The payment choice as selectable cards: an icon tile, the method's name and a one-line hint
 * (online gateway → "you'll pay on the bank's secure page", cash on delivery, bank transfer), the
 * dev mock gateway labelled "test". The chosen bank-transfer card unfolds the payee details (IBAN
 * stays Latin, in `<bdi>`).
 */
export function PaymentMethods({
    methods,
    value,
    onValueChange,
    error,
}: {
    methods: PaymentMethod[];
    value: number | null;
    onValueChange: (id: number) => void;
    error?: string | null;
}) {
    const t = useTranslations("checkout");
    const tb = useTranslations("bazaar.checkout");
    const hint = (method: PaymentMethod) => {
        if (method.code === "cod") return tb("codHint");
        if (method.code === "bank_transfer") return tb("bankHint");
        if (method.kind === "redirect") return tb("gatewayHint");
        return null;
    };
    return (
        <div className="space-y-2">
            <RadioGroup
                variant="cards"
                label={t("payment")}
                name="bazaar-payment"
                value={value === null ? null : String(value)}
                onValueChange={(next) => onValueChange(Number(next))}
                options={methods.map((method) => {
                    const active = method.id === value;
                    const bank = method.instructions;
                    return {
                        value: String(method.id),
                        label: (
                            <span className="flex items-center gap-3">
                                <PaymentIconTile method={method} />
                                <span className="min-w-0 flex-1">
                                    <span className="block font-bold text-foreground">{method.name}</span>
                                    {hint(method) ? (
                                        <span className="block text-body-sm text-muted-foreground">{hint(method)}</span>
                                    ) : null}
                                </span>
                            </span>
                        ),
                        end: method.test_mode ? <Badge tone="warning">{t("testMode")}</Badge> : undefined,
                        description:
                            active && bank && (bank.iban || bank.account_name) ? (
                                <dl className="mt-3 grid cursor-text select-text gap-1.5 rounded-card bg-surface p-3 text-body-sm">
                                    {bank.iban ? (
                                        <div className="flex justify-between gap-3">
                                            <dt className="text-muted-foreground">
                                                <bdi>{t("iban")}</bdi>
                                            </dt>
                                            <dd dir="ltr" className="font-mono text-foreground">
                                                {bank.iban}
                                            </dd>
                                        </div>
                                    ) : null}
                                    {bank.account_name ? (
                                        <div className="flex justify-between gap-3">
                                            <dt className="text-muted-foreground">{t("accountName")}</dt>
                                            <dd className="text-foreground">{bank.account_name}</dd>
                                        </div>
                                    ) : null}
                                    {bank.bank_name ? (
                                        <div className="flex justify-between gap-3">
                                            <dt className="text-muted-foreground">{t("bankName")}</dt>
                                            <dd className="text-foreground">{bank.bank_name}</dd>
                                        </div>
                                    ) : null}
                                    {bank.notes ? <p className="pt-1 text-muted-foreground">{bank.notes}</p> : null}
                                </dl>
                            ) : undefined,
                    };
                })}
            />
            {error ? (
                <p role="alert" className="text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
        </div>
    );
}
