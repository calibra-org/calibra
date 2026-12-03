"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { ArrowUpRight, Pencil } from "#/icons";
import { formatDateTime, formatMoney } from "#/lib/format";
import { useShippingCarriers, useShippingMethods } from "#/lib/queries/shipping";
import type { AdminOrder } from "#/lib/types";
import { formatSlotDay, formatSlotWindow } from "#/views/orders/shared/delivery-slot";

import { isShipped } from "../shared/order-actions";

import { carrierLabel } from "./order-dialogs";

interface ShippingCardProps {
    order: AdminOrder;
    /** Opens the tracking editor; `undefined` when the order is read-only. */
    onEditTracking?: () => void;
}

/**
 * «ارسال» (`docs/detail-pages.md` §3.3 (4)): before shipment the method (with its carrier's logo), the
 * booked delivery slot and «هنوز ارسال نشده»; after it the carrier, the tracking code with copy, the
 * tracking link and when it went out. Recording a shipment is the header's «ثبت ارسال»; correcting the
 * code is this card's «ویرایش کد رهگیری».
 */
export function ShippingCard({ order, onEditTracking }: ShippingCardProps) {
    const t = useTranslations("Orders.record.shipping");
    const locale = useLocale() as Locale;
    const { data: methods = [] } = useShippingMethods();
    const { data: carriers = [] } = useShippingCarriers();
    const shipped = isShipped(order);
    const info = order.shippingInfo;
    const line = order.shippingLines[0];
    const method = methods.find((row) => row.code === line?.methodCode);
    const methodTitle = line === undefined ? null : line.methodTitle[locale] || line.methodTitle.fa || method?.title || null;
    const methodLogo = method?.carrier_code && method.carrier_code !== "other" ? method.carrier_code : (line?.methodCode ?? null);
    const carrier = carrierLabel(info?.carrier ?? null, carriers, locale);

    return (
        <RecordCard
            id="order-shipping"
            title={t("title")}
            action={
                shipped && onEditTracking !== undefined ? (
                    <Button type="button" variant="ghost" size="sm" onClick={onEditTracking}>
                        <Pencil aria-hidden="true" />
                        {t("editTracking")}
                    </Button>
                ) : undefined
            }
        >
            <KeyValueList>
                <KeyValue
                    label={t("method")}
                    value={
                        methodTitle === null ? (
                            <span className="text-muted-foreground">{t("noMethod")}</span>
                        ) : (
                            <span className="inline-flex items-center gap-2">
                                <ProviderLogo code={methodLogo} size="sm" name={methodTitle} />
                                {methodTitle}
                            </span>
                        )
                    }
                />
                {order.deliverySlot !== null && (
                    <KeyValue
                        label={t("slot")}
                        value={
                            <span data-testid="order-delivery-slot">
                                {formatSlotDay(order.deliverySlot.date, locale)}{" "}
                                <bdi dir="ltr" className="tabular-nums">
                                    {formatSlotWindow(order.deliverySlot, locale)}
                                </bdi>
                                {order.deliverySlot.surcharge > 0 && (
                                    <span className="block text-meta text-muted-foreground">
                                        {t("surcharge", { amount: formatMoney(order.deliverySlot.surcharge, locale) })}
                                    </span>
                                )}
                            </span>
                        }
                    />
                )}
                {!shipped && (
                    <KeyValue
                        label={t("state")}
                        value={
                            <span className="text-muted-foreground">
                                {["completed", "refunded", "cancelled"].includes(order.status)
                                    ? t("noShipment")
                                    : t("notShipped")}
                            </span>
                        }
                    />
                )}
                {shipped && (
                    <>
                        <KeyValue
                            label={t("carrier")}
                            value={
                                carrier === null ? (
                                    <span className="text-muted-foreground">{t("ownCourier")}</span>
                                ) : (
                                    <span className="inline-flex items-center gap-2">
                                        <ProviderLogo code={info?.carrier ?? null} size="sm" name={carrier} />
                                        {carrier}
                                    </span>
                                )
                            }
                        />
                        <KeyValue
                            label={t("tracking")}
                            value={
                                info?.trackingNumber ? (
                                    <bdi dir="ltr" className="tabular-nums" data-testid="tracking-code">
                                        {info.trackingNumber}
                                    </bdi>
                                ) : (
                                    <span className="text-muted-foreground">{t("noTracking")}</span>
                                )
                            }
                            copy={info?.trackingNumber ?? undefined}
                            copyLabel={t("copyTracking")}
                        />
                        {info?.shippedAt && <KeyValue label={t("shippedAt")} value={formatDateTime(info.shippedAt, locale)} />}
                    </>
                )}
            </KeyValueList>
            {shipped && info?.trackingUrl && (
                <a
                    href={info.trackingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 self-start text-link text-ui hover:underline"
                >
                    {t("track")}
                    <ArrowUpRight aria-hidden="true" className="size-3.5" />
                </a>
            )}
        </RecordCard>
    );
}
