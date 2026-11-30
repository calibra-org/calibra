"use client";

import { CalendarClock, ClipboardList, MapPin, MessageSquareText, Truck, UserRoundCheck, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { formatAddressLine } from "#/lib/address";
import type { CheckoutController } from "#/lib/client/use-checkout";
import type { Region } from "#/lib/data";
import { dayCardLabel, windowLabel } from "#/lib/delivery-slots";
import { cn } from "#/templates/bazaar/lib/cn";

import { CouponBox } from "../cart/coupon-box";
import { Textarea } from "../ui/field";
import { Notice } from "../ui/notice";
import { FOCUS_RING } from "../ui/styles";

import { PaymentMethods } from "./payment-methods";
import { CheckoutSection } from "./section";

/**
 * Step 2, "Payment & review": a recap of where and when the order ships (each row edits step 1),
 * the payment methods, discount codes and an optional note for the shop. Placing the order is the
 * summary's / sticky bar's button.
 */
export function PaymentStep({
    checkout,
    regions,
    signedIn,
    onEditDelivery,
}: {
    checkout: CheckoutController;
    regions: Region[];
    signedIn: boolean;
    onEditDelivery: () => void;
}) {
    const t = useTranslations("checkout");
    const ta = useTranslations("addresses");
    const td = useTranslations("delivery");
    const tb = useTranslations("bazaar.checkout");
    const tc = useTranslations("common");
    const tv = useTranslations("checkout.verify");
    const locale = useLocale();
    const [noteOpen, setNoteOpen] = useState(checkout.note !== "");
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;

    const address =
        checkout.usingSaved && checkout.selected
            ? formatAddressLine(
                  checkout.selected,
                  provinceName(checkout.selected.region_id),
                  { plaque: ta("plaque"), unit: ta("unit") },
                  locale,
              )
            : formatAddressLine(
                  {
                      id: "draft",
                      region_id: checkout.draft.regionId,
                      city: checkout.draft.city,
                      address_line_1: checkout.draft.addressLine1,
                      plaque: checkout.draft.plaque,
                      unit: checkout.draft.unit,
                  },
                  provinceName(checkout.draft.regionId),
                  { plaque: ta("plaque"), unit: ta("unit") },
                  locale,
              );
    const slot = checkout.slotSelected;
    const rows = [
        { key: "address", Icon: MapPin, label: tb("deliverTo"), value: address },
        checkout.selectedRate ? { key: "method", Icon: Truck, label: t("shipping"), value: checkout.selectedRate.title } : null,
        slot
            ? {
                  key: "slot",
                  Icon: CalendarClock,
                  label: td("title"),
                  value: `${dayCardLabel(slot.date, locale).full}، ${windowLabel(slot.starts_at, slot.ends_at, locale)}`,
              }
            : null,
    ].filter((row) => row !== null);

    return (
        <div className="space-y-4">
            <CheckoutSection
                title={tb("review")}
                icon={ClipboardList}
                aside={
                    <button
                        type="button"
                        onClick={onEditDelivery}
                        className={cn(
                            "rounded-control px-1 py-1 text-body-sm font-bold text-accent-ink hover:underline",
                            FOCUS_RING,
                        )}
                    >
                        {tc("edit")}
                    </button>
                }
            >
                <dl className="divide-y divide-divider">
                    {rows.map((row) => (
                        <div key={row.key} className="flex gap-3 py-2.5 first:pt-0 last:pb-0">
                            <row.Icon aria-hidden="true" className="mt-1 size-4.5 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                                <dt className="text-caption text-muted-foreground">{row.label}</dt>
                                <dd className="text-body text-foreground">{row.value}</dd>
                            </div>
                        </div>
                    ))}
                </dl>
            </CheckoutSection>

            <CheckoutSection id="bazaar-payment-step" title={t("payment")} icon={Wallet}>
                {checkout.methods.length === 0 ? (
                    <Notice tone="warning">{t("noPayment")}</Notice>
                ) : (
                    <PaymentMethods
                        methods={checkout.methods}
                        value={checkout.methodId}
                        onValueChange={checkout.pickMethod}
                        error={checkout.stepError.payment}
                    />
                )}
                {checkout.method?.kind === "redirect" ? (
                    <Notice plain live={false} tone="info" className="mt-3 text-muted-foreground">
                        {t("redirectNote")}
                    </Notice>
                ) : null}
                <div className="mt-4 border-t border-divider pt-2">
                    <CouponBox cart={checkout.cart} />
                </div>
            </CheckoutSection>

            <CheckoutSection title={t("note")} icon={MessageSquareText} className="border-b-0">
                {noteOpen ? (
                    <>
                        <label htmlFor="bazaar-checkout-note" className="sr-only">
                            {t("note")}
                        </label>
                        <Textarea
                            id="bazaar-checkout-note"
                            maxLength={2000}
                            placeholder={t("notePlaceholder")}
                            value={checkout.note}
                            onChange={(event) => checkout.setNote(event.target.value)}
                        />
                    </>
                ) : (
                    <button
                        type="button"
                        onClick={() => setNoteOpen(true)}
                        className={cn("text-body-sm font-bold text-accent-ink hover:underline", FOCUS_RING)}
                    >
                        + {tb("addNote")}
                    </button>
                )}
                {!signedIn && !checkout.verifiesPhone ? (
                    <p className="mt-3 text-caption text-muted-foreground">{tb("guestReceipt")}</p>
                ) : null}
            </CheckoutSection>
            {checkout.verifiesPhone ? (
                <div
                    data-testid="guest-account-note"
                    className="flex gap-3 rounded-tile border border-divider bg-accent-soft/30 p-3 lg:p-4"
                >
                    <UserRoundCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent-ink" />
                    <p className="text-body-sm text-foreground">{tv("guestNote")}</p>
                </div>
            ) : null}
        </div>
    );
}
