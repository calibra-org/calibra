import { formatDeliveryRange } from "@calibra/shared/delivery-estimate";
import { CalendarClock, PackageCheck, Truck } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { DeliverTo } from "#/components/layout/deliver-to";
import { preselectAddress } from "#/lib/address";
import { type CustomerAddress, getAddresses, getMe, getMoneyConfig, getRegions, getShippingEstimate } from "#/lib/data";
import { fastestEstimate } from "#/lib/delivery-estimate";
import { dayCardLabel, windowLabel } from "#/lib/delivery-slots";
import { formatPrice } from "#/lib/format";
import { deliverTo } from "#/lib/session";

/**
 * The product page's delivery line: "ارسال به <city> از <cheapest rate>" and, when a method books
 * time slots, the earliest delivery. The destination is the header's deliver-to choice (a saved
 * address's province for a signed-in shopper, the picked province / city for a guest); without one
 * it invites the shopper to choose. Costs are the API's, for an order of this product's price — so
 * a free-shipping threshold this product alone reaches shows as free.
 */
export async function ShippingEstimateLine({ amount }: { amount: number }) {
    const [t, locale, me, chosen, regions] = await Promise.all([
        getTranslations("delivery"),
        getLocale(),
        getMe(),
        deliverTo(),
        getRegions(),
    ]);
    let addresses: CustomerAddress[] = [];
    if (me) {
        try {
            addresses = await getAddresses();
        } catch {
            addresses = [];
        }
    }
    const address = me ? preselectAddress(addresses, chosen.addressId) : null;
    const regionId = address?.region_id ?? chosen.regionId;
    if (!regionId) {
        return (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Truck aria-hidden="true" className="size-4 shrink-0" />
                <span>{t("pdpChoose")}</span>
                <DeliverTo />
            </div>
        );
    }
    const [estimate, money] = await Promise.all([getShippingEstimate(regionId, amount), getMoneyConfig()]);
    if (!estimate) return null;
    const place = address?.city || chosen.cityName || regions.find((r) => r.id === regionId)?.name || "";
    if (!estimate.available || estimate.min_cost === null) {
        return (
            <p className="flex items-center gap-2 text-sm text-warning-ink" data-testid="shipping-estimate">
                <Truck aria-hidden="true" className="size-4 shrink-0" />
                {t("pdpUnavailable", { place })}
            </p>
        );
    }
    const earliest = estimate.rates
        .map((rate) => rate.earliest_slot)
        .filter((slot): slot is NonNullable<typeof slot> => slot !== null)
        .sort((a, b) => `${a.date}${a.starts_at}`.localeCompare(`${b.date}${b.starts_at}`))[0];
    const fastest = fastestEstimate(estimate.rates);
    return (
        <div className="space-y-1.5 text-sm" data-testid="shipping-estimate">
            <p className="flex items-center gap-2 text-foreground">
                <Truck aria-hidden="true" className="size-4 shrink-0 text-accent-ink" />
                {estimate.min_cost === 0
                    ? t("pdpFree", { place })
                    : t("pdpFrom", { place, price: formatPrice(estimate.min_cost, money, locale) })}
            </p>
            {fastest ? (
                <p className="flex items-center gap-2 font-medium text-success-ink" data-testid="shipping-eta">
                    <PackageCheck aria-hidden="true" className="size-4 shrink-0" />
                    {fastest.carrier
                        ? t("pdpEstimateBy", {
                              range: formatDeliveryRange(fastest.from, fastest.to, locale),
                              carrier: fastest.carrier.name,
                          })
                        : t("pdpEstimate", { range: formatDeliveryRange(fastest.from, fastest.to, locale) })}
                </p>
            ) : null}
            {earliest ? (
                <p className="flex items-center gap-2 text-muted-foreground">
                    <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
                    {t("pdpEarliest", {
                        day: dayCardLabel(earliest.date, locale).full,
                        window: windowLabel(earliest.starts_at, earliest.ends_at, locale),
                    })}
                </p>
            ) : null}
        </div>
    );
}
