import { formatDeliveryRange } from "@calibra/shared/delivery-estimate";
import { CalendarClock, Download, PackageCheck, ShieldCheck, Truck, type LucideIcon } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { getMoneyConfig } from "#/lib/data";
import { dayCardLabel, windowLabel } from "#/lib/delivery-slots";
import { formatPrice, localizeTextDigits } from "#/lib/format";
import type { ShippingEstimateModel } from "#/lib/page-models/shipping-estimate";
import { cn } from "#/templates/bazaar/lib/cn";

import { DeliverTo, type DeliverToData } from "../shell/deliver-to";

function Row({
    icon: Icon,
    tone = "muted",
    children,
}: {
    icon: LucideIcon;
    tone?: "muted" | "accent" | "warning";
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
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-body-sm">{children}</div>
        </div>
    );
}

/**
 * The product's service rows (warranty, delivery estimate to the shopper's deliver-to choice,
 * digital delivery), rendered on the server and slotted into the desktop buy box and the phone's
 * services card. Rows without data are left out.
 */
export async function ServiceRows({
    warranty,
    digital,
    estimate,
    deliverTo,
}: {
    warranty: string | null | undefined;
    digital: boolean;
    estimate: ShippingEstimateModel | null;
    deliverTo: DeliverToData;
}) {
    const [t, td, locale, money] = await Promise.all([
        getTranslations("bazaar.pdp"),
        getTranslations("delivery"),
        getLocale(),
        getMoneyConfig(),
    ]);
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
            ) : (
                deliveryRow({ estimate, deliverTo, td, price: (minCost) => formatPrice(minCost, money, locale), locale })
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
            <Row icon={Truck}>
                <span className="text-muted-foreground">{td("pdpChoose")}</span>
                <DeliverTo data={deliverTo} className="-ms-2 self-start" />
            </Row>
        );
    }
    if (estimate.kind === "unavailable") {
        return (
            <Row icon={Truck} tone="warning">
                <span className="text-warning-ink" data-testid="shipping-estimate">
                    {td("pdpUnavailable", { place: estimate.place })}
                </span>
            </Row>
        );
    }
    return (
        <Row icon={Truck} tone="accent">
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
