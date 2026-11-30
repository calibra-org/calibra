"use client";

import { ChevronDown, TicketPercent, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { useMoney } from "#/components/money";
import { useCartActions } from "#/lib/client/use-cart";
import type { Cart } from "#/lib/data";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button } from "../ui/button";
import { Input } from "../ui/field";
import { Spinner } from "../ui/spinner";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

/**
 * Discount codes: applied codes as removable chips, and a disclosure row ("have a discount code?")
 * that opens the code field. The API validates each code against the live cart and its reason
 * (expired, minimum spend, not applicable…) shows under the field in the shopper's language.
 */
export function CouponBox({ cart, className }: { cart: Cart; className?: string }) {
    const t = useTranslations("cart");
    const tb = useTranslations("bazaar.cart");
    const toast = useToast();
    const { format } = useMoney();
    const { applyCoupon, removeCoupon } = useCartActions();
    const [code, setCode] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [open, setOpen] = useState(false);
    const [removing, setRemoving] = useState<string | null>(null);
    const applied = cart.applied_coupons;

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const value = code.trim();
        if (!value) {
            setError(t("couponEmpty"));
            return;
        }
        setError(null);
        const result = await applyCoupon.run(value);
        if (!result.ok) {
            setError(result.error);
            return;
        }
        setCode("");
        setOpen(false);
        const saved = result.data.totals.discount_total + result.data.totals.discount_tax_total;
        toast({
            tone: "success",
            title: t("couponApplied", { code: value.toUpperCase() }),
            description: saved > 0 ? t("couponSaving", { amount: format(saved) }) : undefined,
        });
    };

    const remove = async (value: string) => {
        setRemoving(value);
        const result = await removeCoupon.run(value);
        setRemoving(null);
        if (!result.ok) toast({ tone: "error", title: result.error });
    };

    const showField = open || error !== null;

    return (
        <div className={cn("space-y-3", className)}>
            {applied.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label={t("appliedCodes")}>
                    {applied.map((coupon) => (
                        <li
                            key={coupon.coupon_id}
                            className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-success/30 bg-success-soft ps-2.5 pe-1 text-body-sm font-bold text-success-ink"
                        >
                            <TicketPercent aria-hidden="true" className="size-4" />
                            <bdi dir="ltr" className="tracking-wide">
                                {coupon.code}
                            </bdi>
                            <button
                                type="button"
                                aria-label={t("removeCoupon", { code: coupon.code })}
                                disabled={removing !== null}
                                onClick={() => void remove(coupon.code)}
                                className={cn(
                                    "grid size-6 place-items-center rounded-full transition-colors hover:bg-success/15 disabled:opacity-50",
                                    FOCUS_RING,
                                )}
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
            <button
                type="button"
                aria-expanded={showField}
                aria-controls="bazaar-coupon"
                onClick={() => setOpen((value) => !value)}
                className={cn(
                    "flex min-h-11 w-full items-center gap-2 rounded-control text-body font-medium text-foreground",
                    FOCUS_RING,
                )}
            >
                <TicketPercent aria-hidden="true" className="size-5 text-accent-ink" />
                <span className="flex-1 text-start">{applied.length > 0 ? t("addAnotherCode") : tb("couponToggle")}</span>
                <ChevronDown
                    aria-hidden="true"
                    className={cn("size-4 text-muted-foreground transition-transform", showField && "rotate-180")}
                />
            </button>
            {showField ? (
                <form id="bazaar-coupon" onSubmit={(event) => void submit(event)} noValidate className="space-y-2">
                    <label htmlFor="bazaar-coupon-code" className="sr-only">
                        {t("coupon")}
                    </label>
                    <div className="flex gap-2">
                        <Input
                            id="bazaar-coupon-code"
                            value={code}
                            onChange={(event) => {
                                setCode(event.target.value);
                                if (error) setError(null);
                            }}
                            placeholder={t("couponPlaceholder")}
                            dir="ltr"
                            autoComplete="off"
                            autoCapitalize="characters"
                            enterKeyHint="go"
                            spellCheck={false}
                            invalid={error !== null}
                            aria-describedby={error ? "bazaar-coupon-code-message" : undefined}
                            className="min-w-0 flex-1 tracking-wide uppercase placeholder:normal-case"
                        />
                        <Button type="submit" variant="outline" loading={applyCoupon.isPending}>
                            {t("applyCoupon")}
                        </Button>
                    </div>
                    {error ? (
                        <p id="bazaar-coupon-code-message" role="alert" className="text-body-sm text-danger-ink">
                            {error}
                        </p>
                    ) : null}
                </form>
            ) : null}
        </div>
    );
}
