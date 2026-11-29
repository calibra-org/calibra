"use client";

import { Tag, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { applyCoupon, removeCoupon } from "#/actions/cart";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/field";
import type { Cart } from "#/lib/data";

/** Apply / remove discount codes. The API validates the code and reports why one doesn't apply. */
export function CouponForm({ cart, onCart }: { cart: Cart; onCart: (cart: Cart) => void }) {
    const t = useTranslations("cart");
    const [code, setCode] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!code.trim()) return;
        setError(null);
        startTransition(async () => {
            const result = await applyCoupon(code);
            if (result.ok) {
                onCart(result.data);
                setCode("");
            } else setError(result.error);
        });
    };

    return (
        <div className="space-y-3">
            <form onSubmit={submit} className="flex gap-2">
                <label htmlFor="coupon" className="sr-only">
                    {t("coupon")}
                </label>
                <div className="relative flex-1">
                    <Tag
                        aria-hidden="true"
                        className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        id="coupon"
                        value={code}
                        onChange={(event) => setCode(event.target.value)}
                        placeholder={t("couponPlaceholder")}
                        className="ps-10 uppercase"
                        dir="ltr"
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? "coupon-error" : undefined}
                        autoComplete="off"
                    />
                </div>
                <Button type="submit" variant="outline" loading={pending}>
                    {t("applyCoupon")}
                </Button>
            </form>
            {error ? (
                <p id="coupon-error" role="alert" className="text-xs text-danger">
                    {error}
                </p>
            ) : null}
            {cart.applied_coupons.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                    {cart.applied_coupons.map((coupon) => (
                        <li
                            key={coupon.coupon_id}
                            className="inline-flex items-center gap-1.5 rounded-full bg-success-soft py-1 ps-3 pe-1 text-xs font-bold text-success"
                        >
                            <span dir="ltr">{coupon.code}</span>
                            <button
                                type="button"
                                aria-label={t("removeCoupon", { code: coupon.code })}
                                onClick={() =>
                                    startTransition(async () => {
                                        const result = await removeCoupon(coupon.code);
                                        if (result.ok) onCart(result.data);
                                        else setError(result.error);
                                    })
                                }
                                className="grid size-6 place-items-center rounded-full hover:bg-success/15"
                            >
                                <X aria-hidden="true" className="size-3.5" />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}
