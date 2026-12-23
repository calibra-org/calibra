import { formatDeliveryRange } from "@raayti/shared/delivery-estimate";
import { CalendarClock, Download, PackageCheck, ShieldCheck, Truck, type LucideIcon } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";

import { getMoneyConfig } from "#/lib/data";
import { dayCardLabel, windowLabel } from "#/lib/delivery-slots";
import { formatPrice, localizeTextDigits } from "#/lib/format";
import { loadShippingEstimate, type ShippingEstimateModel } from "#/lib/page-models/shipping-estimate";
import { cn } from "#/templates/bazaar/lib/cn";

import { DeliverTo, type DeliverToData } from "../shell/deliver-to";
import { getShellDeliverTo } from "../shell/load-shell";
import { SkeletonText } from "../ui/feedback";

function Row({
    icon: Icon,
    tone = "muted",
    className,
    children,
}: {
    icon: LucideIcon;
    tone?: "muted" | "accent" | "warning";
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className="flex items-start gap-3 py-3">
            <Icon
                aria-hidden="true"
                className={cn(
                    "mt-0.5 size-5 shrink-0",
                    tone === "accent" && "text-accent-ink",
                    tone === "warning" && "text-warning-ink",
                    tone === "muted" && "text-muted-foreground",
                )}
            />
            <div className={cn("flex min-w-0 flex-1 flex-col gap-0.5 text-body-sm", className)}>{children}</div>
        </div>
    );
}

/**
 * The shipping row for the shopper's deliver-to choice: reads their cookie / address book and prices
 * shipping for it, so it is a hole of the cached product page and streams in after it.
 */
async function DeliveryRowLive({ price }: { price: number }) {
    const [td, locale, money, estimate, deliverTo] = await Promise.all([
        getTranslations("delivery"),
        getLocale(),
        getMoneyConfig(),
        loadShippingEstimate(price),
        getShellDeliverTo(),
    ]);
    return deliveryRow({ estimate, deliverTo, td, price: (minCost) => formatPrice(minCost, money, locale), locale });
}

/**
 * The delivery row is two lines tall whatever it says ("choose an address" over its button, or the
 * cost over the estimate): it arrives after the page, and the price and the button sit right under it.
 */
const DELIVERY_BOX = "min-h-14";

/** The delivery row while the shopper's estimate streams in. */
function DeliveryRowPlaceholder() {
    return (
        <Row icon={Truck} className={DELIVERY_BOX}>
            <SkeletonText widths={["w-44"]} />
            <SkeletonText className="mt-1" widths={["w-28"]} />
        </Row>
    );
}

/**
 * The product's service rows (warranty, then digital delivery or the shipping estimate), rendered on
 * the server and slotted into the desktop buy box and the phone's services card; rows without data
 * are left out. The page around it is cached per shop; the shipping row depends on the shopper's
 * deliver-to choice, so it is a `<Suspense>` hole. `pending` (the page's loading state) keeps that
 * hole's placeholder and reads nothing.
 */
export async function ServiceRows({
    warranty,
    digital,
    price,
    pending = false,
}: {
    warranty: string | null | undefined;
    digital: boolean;
    /** The product's current price (the estimate's basket amount). */
    price: number;
    pending?: boolean;
}) {
    const [t, locale] = await Promise.all([getTranslations("bazaar.pdp"), getLocale()]);
    return (
        <>
            {warranty ? (
                <Row icon={ShieldCheck} tone="accent">
                    <span className="font-medium text-foreground">{localizeTextDigits(warranty, locale)}</span>
                </Row>
            ) : null}
            {digital ? (
                <Row icon={Download} tone="accent">
                    <span className="font-medium text-foreground">{t("digital")}</span>
                </Row>
            ) : pending ? (
                <DeliveryRowPlaceholder />
            ) : (
                <Suspense fallback={<DeliveryRowPlaceholder />}>
                    <DeliveryRowLive price={price} />
                </Suspense>
            )}
        </>
    );
}

/** The delivery row for each estimate state (decision table; `null` hides the row). */
function deliveryRow({
    estimate,
    deliverTo,
    td,
    price,
    locale,
}: {
    estimate: ShippingEstimateModel | null;
    deliverTo: DeliverToData;
    td: Awaited<ReturnType<typeof getTranslations<"delivery">>>;
    price: (minCost: number) => string;
    locale: string;
}): ReactNode {
    if (!estimate) return null;
    if (estimate.kind === "choose") {
        return (
            <Row icon={Truck} className={DELIVERY_BOX}>
                <span className="text-muted-foreground">{td("pdpChoose")}</span>
                <DeliverTo data={deliverTo} className="-ms-2 self-start" />
            </Row>
        );
    }
    if (estimate.kind === "unavailable") {
        return (
            <Row icon={Truck} tone="warning" className={DELIVERY_BOX}>
                <span className="text-warning-ink" data-testid="shipping-estimate">
                    {td("pdpUnavailable", { place: estimate.place })}
                </span>
            </Row>
        );
    }
    return (
        <Row icon={Truck} tone="accent" className={DELIVERY_BOX}>
            <span className="font-medium text-foreground" data-testid="shipping-estimate">
                {estimate.minCost === 0
                    ? td("pdpFree", { place: estimate.place })
                    : td("pdpFrom", { place: estimate.place, price: price(estimate.minCost) })}
            </span>
            {estimate.fastest ? (
                <span className="flex items-center gap-1 font-medium text-success-ink" data-testid="shipping-eta">
                    <PackageCheck aria-hidden="true" className="size-3.5 shrink-0" />
                    {estimate.fastest.carrier
                        ? td("pdpEstimateBy", {
                              range: formatDeliveryRange(estimate.fastest.from, estimate.fastest.to, locale),
                              carrier: estimate.fastest.carrier.name,
                          })
                        : td("pdpEstimate", { range: formatDeliveryRange(estimate.fastest.from, estimate.fastest.to, locale) })}
                </span>
            ) : null}
            {estimate.earliest ? (
                <span className="flex items-center gap-1 text-muted-foreground">
                    <CalendarClock aria-hidden="true" className="size-3.5 shrink-0" />
                    {td("pdpEarliest", {
                        day: dayCardLabel(estimate.earliest.date, locale).full,
                        window: windowLabel(estimate.earliest.starts_at, estimate.earliest.ends_at, locale),
                    })}
                </span>
            ) : null}
        </Row>
    );
}
