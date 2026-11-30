"use client";

import { cn } from "@calibra/shared";
import { CalendarClock, PackageCheck, Store, Truck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";

import { Price } from "#/components/money";
import { carrierLogoSrc } from "#/lib/carriers";
import { deliveryPromise, isFreeRate, type RateDelivery } from "#/lib/delivery-estimate";

export interface ShippingRateView extends RateDelivery {
    title: string;
    description: string | null;
    carrier: { code: string; name: string } | null;
    total: number;
}

/** Who delivers, as a square tile: the carrier's official logo, else a truck (courier) or store (pickup). */
export function CarrierLogo({
    rate,
    className,
}: {
    rate: Pick<ShippingRateView, "carrier" | "delivery_mode">;
    className?: string;
}) {
    const src = carrierLogoSrc(rate.carrier?.code);
    const Icon = rate.delivery_mode === "pickup" ? Store : Truck;
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-surface",
                className,
            )}
        >
            {src ? (
                <Image src={src} alt="" width={40} height={40} unoptimized className="size-[78%] object-contain" />
            ) : (
                <Icon className="size-5 text-muted-foreground" />
            )}
        </span>
    );
}

/** The promise of a rate in the shopper's language («ارسال از ۱۲ آذر · تحویل ۱۳ تا ۱۶ آذر»), or `null`. */
export function useRatePromise() {
    const locale = useLocale();
    const t = useTranslations("delivery.promise");
    return (rate: RateDelivery): string | null => {
        const promise = deliveryPromise(rate, locale);
        switch (promise.kind) {
            case "range":
                return t("range", { dispatch: promise.dispatch, range: promise.range });
            case "dispatch":
            case "ready":
                return t(promise.kind, { dispatch: promise.dispatch });
            case "scheduled":
                return t("scheduled");
            default:
                return null;
        }
    };
}

/**
 * The body of one shipping option in the default template's checkout: carrier logo, localized
 * title, the merchant's short line, the delivery promise and the price («رایگان» only at zero).
 */
export function ShippingRateContent({ rate }: { rate: ShippingRateView }) {
    const t = useTranslations("checkout");
    const promiseOf = useRatePromise();
    const promise = promiseOf(rate);
    const PromiseIcon =
        rate.delivery_mode === "scheduled" ? CalendarClock : rate.delivery_mode === "pickup" ? PackageCheck : Truck;
    return (
        <span className="flex items-start gap-3">
            <CarrierLogo rate={rate} />
            <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-3">
                    <span className="font-semibold text-foreground">{rate.title}</span>
                    {isFreeRate(rate.total) ? (
                        <span className="shrink-0 rounded-full bg-success-soft px-2 py-0.5 text-xs font-bold text-success-ink">
                            {t("free")}
                        </span>
                    ) : (
                        <Price value={rate.total} className="shrink-0 text-sm font-bold text-foreground" />
                    )}
                </span>
                {rate.description ? <span className="mt-0.5 block text-xs text-muted-foreground">{rate.description}</span> : null}
                {promise ? (
                    <span
                        className={cn(
                            "mt-1 flex items-start gap-1.5 text-xs",
                            rate.delivery_mode === "scheduled" ? "text-muted-foreground" : "font-medium text-success-ink",
                        )}
                    >
                        <PromiseIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                        {promise}
                    </span>
                ) : null}
            </span>
        </span>
    );
}
