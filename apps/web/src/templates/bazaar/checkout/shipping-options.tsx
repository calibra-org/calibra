"use client";

import { CalendarClock, Info, PackageCheck, Truck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { type DeliveryPromise, deliveryPromise, isFreeRate, type RateDelivery } from "#/lib/delivery-estimate";
import { cn } from "#/templates/bazaar/lib/cn";

import { Amount } from "../ui/amount";
import { CarrierMark } from "../ui/carrier-mark";
import { RadioGroup } from "../ui/controls";
import { FOCUS_RING } from "../ui/styles";
import { Tooltip } from "../ui/tooltip";

export interface ShippingOption extends RateDelivery {
    id: number;
    title: string;
    description: string | null;
    carrier: { code: string; name: string } | null;
    total: number;
}

/** The promise line under an option's title, with an icon for its kind and a tooltip on how estimates work. */
function PromiseLine({ promise }: { promise: DeliveryPromise }) {
    const t = useTranslations("delivery.promise");
    const td = useTranslations("delivery");
    if (promise.kind === "none") return null;
    const Icon = promise.kind === "scheduled" ? CalendarClock : promise.kind === "ready" ? PackageCheck : Truck;
    let text: string;
    if (promise.kind === "range") text = t("range", { dispatch: promise.dispatch, range: promise.range });
    else if (promise.kind === "scheduled") text = t("scheduled");
    else text = t(promise.kind, { dispatch: promise.dispatch });
    return (
        <span
            data-testid="shipping-promise"
            className={cn(
                "mt-1 flex items-start gap-1.5 text-body-sm",
                promise.kind === "scheduled" ? "text-muted-foreground" : "font-medium text-success-ink",
            )}
        >
            <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{text}</span>
            {promise.kind === "range" || promise.kind === "dispatch" ? (
                <Tooltip
                    trigger={
                        <button
                            type="button"
                            aria-label={td("estimateHow")}
                            className={cn("-m-1 rounded-pill p-1 text-muted-foreground", FOCUS_RING)}
                        >
                            <Info aria-hidden="true" className="size-3.5" />
                        </button>
                    }
                >
                    {td("estimateHowBody")}
                </Tooltip>
            ) : null}
        </span>
    );
}

/**
 * The delivery methods for the shopper's province as selectable cards (the bazaar `RadioGroup`,
 * Base UI underneath): who delivers (the carrier's official logo, the shop courier or pickup), the
 * localized title and the merchant's short line, what it promises (an estimated delivery range for
 * carriers, "pick a day and time" for the shop's scheduled courier, the ready day for pickup) and
 * the price — «رایگان» only when the API prices it at zero. Mobile-first: the price sits at the row
 * end, the promise wraps under the title.
 */
export function ShippingOptions({
    options,
    selectedId,
    onSelect,
    disabled,
    label,
}: {
    options: ShippingOption[];
    selectedId: number | null;
    onSelect: (id: number) => void;
    disabled?: boolean;
    label: string;
}) {
    const locale = useLocale();
    const t = useTranslations("checkout");
    const td = useTranslations("delivery");
    return (
        <RadioGroup
            variant="cards"
            align="start"
            label={label}
            name="bazaar-shipping-rate"
            value={selectedId === null ? null : String(selectedId)}
            onValueChange={(value) => onSelect(Number(value))}
            className="[&>label]:min-h-18"
            options={options.map((option) => {
                const byline =
                    option.carrier && !option.title.includes(option.carrier.name)
                        ? td("deliveredBy", { carrier: option.carrier.name })
                        : null;
                return {
                    value: String(option.id),
                    disabled,
                    leading: <CarrierMark carrierCode={option.carrier?.code} mode={option.delivery_mode} />,
                    label: (
                        <span data-testid="shipping-option" data-mode={option.delivery_mode}>
                            <span className="block font-bold">{option.title}</span>
                            {byline ? <span className="block text-caption text-muted-foreground">{byline}</span> : null}
                        </span>
                    ),
                    description: (
                        <>
                            {option.description ? <span className="mt-0.5 block">{option.description}</span> : null}
                            <PromiseLine promise={deliveryPromise(option, locale)} />
                        </>
                    ),
                    end: isFreeRate(option.total) ? (
                        <span className="rounded-pill bg-success-soft px-2 py-0.5 text-body-sm font-bold text-success-ink">
                            {t("free")}
                        </span>
                    ) : (
                        <Amount value={option.total} size="sm" className="text-foreground" />
                    ),
                };
            })}
        />
    );
}
