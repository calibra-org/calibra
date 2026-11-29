"use client";

import { cn } from "@calibra/shared";
import { CircleAlert, TicketPercent, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { applyCoupon, removeCoupon } from "#/actions/cart";
import { useMoney } from "#/components/money";
import { Button, Spinner } from "#/components/ui/button";
import { useToast } from "#/components/ui/toast";
import type { Cart } from "#/lib/data";
import { useActionRunner } from "#/lib/use-action";

/**
 * Apply / remove discount codes. The API validates each code against the live cart and answers
 * with a reason (expired, minimum spend not met, usage limit, not applicable, …), which shows as
 * a field error in the shopper's language. An applied code shows as a removable chip, and the
 * saving appears in the totals below.
 */
export function CouponForm({ cart, onCart }: { cart: Cart; onCart: (cart: Cart) => void }) {
    const t = useTranslations("cart");
    const tc = useTranslations("common");
    const toast = useToast();
    const run = useActionRunner();
    const { format } = useMoney();
    const [code, setCode] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [open, setOpen] = useState(false);
    const [applying, startApply] = useTransition();
    const [removing, setRemoving] = useState<string | null>(null);

    const apply = (value: string) => {
        setError(null);
        startApply(async () => {
            const result = await run(() => applyCoupon(value));
            if (result.ok) {
                onCart(result.data);
                setCode("");
                const saved = result.data.totals.discount_total + result.data.totals.discount_tax_total;
                toast({
                    tone: "success",
                    title: t("couponApplied", { code: value.trim().toUpperCase() }),
                    body: saved > 0 ? t("couponSaving", { amount: format(saved) }) : undefined,
                });
            } else {
                setError(result.error);
                if (result.retryable) {
                    toast({ tone: "error", title: result.error, action: { label: tc("retry"), onClick: () => apply(value) } });
                }
            }
        });
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!code.trim()) {
            setError(t("couponEmpty"));
            return;
        }
        apply(code);
    };

    const remove = async (value: string) => {
        setRemoving(value);
        const result = await run(() => removeCoupon(value));
        setRemoving(null);
        if (result.ok) onCart(result.data);
        else {
            if (result.cart) onCart(result.cart);
            toast({ tone: "error", title: result.error });
        }
    };

    const showForm = open || cart.applied_coupons.length === 0 || error !== null;

    return (
        <div className="space-y-3">
            {cart.applied_coupons.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label={t("appliedCodes")}>
                    {cart.applied_coupons.map((coupon) => (
                        <li
                            key={coupon.coupon_id}
                            className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-soft py-1 ps-2.5 pe-1 text-sm font-semibold text-success-ink"
                        >
                            <TicketPercent aria-hidden="true" className="size-4" />
                            <span dir="ltr" className="tracking-wide">
                                {coupon.code}
                            </span>
                            <button
                                type="button"
                                aria-label={t("removeCoupon", { code: coupon.code })}
                                disabled={removing !== null}
                                onClick={() => void remove(coupon.code)}
                                className="grid size-6 place-items-center rounded-full transition hover:bg-success/15 disabled:opacity-50"
                            >
                                {removing === coupon.code ? (
                                    <Spinner className="size-3" />
                                ) : (
                                    <X aria-hidden="true" className="size-3.5" />
                                )}
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
            {showForm ? (
                <form onSubmit={submit} noValidate className="space-y-2">
                    <label htmlFor="coupon" className="text-sm font-medium text-foreground">
                        {t("coupon")}
                    </label>
                    <div className="flex gap-2">
                        <input
                            id="coupon"
                            value={code}
                            onChange={(event) => {
                                setCode(event.target.value);
                                if (error) setError(null);
                            }}
                            placeholder={t("couponPlaceholder")}
                            dir="ltr"
                            autoComplete="off"
                            autoCapitalize="characters"
                            spellCheck={false}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? "coupon-error" : undefined}
                            className={cn(
                                "h-11 min-w-0 flex-1 rounded-lg border border-border-strong bg-field px-3.5 text-sm tracking-wide text-foreground uppercase shadow-xs outline-none transition placeholder:tracking-normal placeholder:text-muted-foreground placeholder:normal-case",
                                "focus:border-accent-ink focus:ring-4 focus:ring-ring aria-invalid:border-danger",
                            )}
                        />
                        <Button type="submit" variant="outline" loading={applying}>
                            {t("applyCoupon")}
                        </Button>
                    </div>
                    {error ? (
                        <p id="coupon-error" role="alert" className="flex items-start gap-1.5 text-xs leading-5 text-danger-ink">
                            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                            {error}
                        </p>
                    ) : null}
                </form>
            ) : (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="text-sm font-semibold text-accent-ink hover:underline"
                >
                    {t("addAnotherCode")}
                </button>
            )}
        </div>
    );
}
