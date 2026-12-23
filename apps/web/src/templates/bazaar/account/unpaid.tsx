"use client";

import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { Button } from "../ui/button";
import { LabelSkeleton } from "../ui/feedback";
import { Notice } from "../ui/notice";
import { RADIO_DOT, RADIO_GROUP_LAYOUT, RADIO_ROW } from "../ui/radio-styles";

/**
 * Which of the shopper's orders wait for a payment, as the lists they came from said it (this tab's
 * memory only). Opening one of them then shows the pay-again panel's place from the start: it sits
 * above the items, and would push them down by a third of the screen when the order arrives.
 */
const unpaid = new Set<number>();
/** How many ways to pay the last such order offered. */
let choices = 2;

/** Keeps what a list or an order page knows about an order's payment. Draws nothing. */
export function RememberUnpaid({ orderId, awaiting, methods }: { orderId: number; awaiting: boolean; methods?: number }) {
    useEffect(() => {
        if (awaiting) unpaid.add(orderId);
        else unpaid.delete(orderId);
        if (awaiting && methods) choices = methods;
    }, [orderId, awaiting, methods]);
    return null;
}

/** The order the address names, once the router has set it. */
function orderInAddress(): number {
    return Number(/\/orders\/(\d+)$/.exec(window.location.pathname)?.[1]);
}

/** The pay-again panel of an order known to be unpaid while its page loads; nothing for any other. */
export function UnpaidPanelSkeleton() {
    const t = useTranslations("result");
    const tb = useTranslations("bazaar.account");
    const [shown, setShown] = useState(0);
    useLayoutEffect(() => {
        /* oxlint-disable-next-line react/set-state-in-effect -- the address is only the new page's once it has committed; before paint, so nothing flashes */
        if (unpaid.has(orderInAddress())) setShown(choices);
    }, []);
    if (shown === 0) return null;
    return (
        <Notice tone="warning" title={tb("awaitingPaymentTitle")} live={false}>
            <div className="mt-2 flex flex-col gap-3" inert>
                <p className="text-body font-bold text-foreground">{t("retryWith")}</p>
                <div className={cn(RADIO_GROUP_LAYOUT.cards, "sm:grid-cols-2")}>
                    {Array.from({ length: shown }, (_, index) => (
                        <div key={index} className={cn("flex items-center gap-3", RADIO_ROW.cards)}>
                            <span className={RADIO_DOT} />
                            <span className="block min-w-0 flex-1 text-body">
                                <LabelSkeleton>{t("retryWith")}</LabelSkeleton>
                            </span>
                        </div>
                    ))}
                </div>
                <Button size="lg" block iconStart={<RotateCw aria-hidden="true" className="size-4.5" />} className="lg:w-auto">
                    {t("retryPayment")}
                </Button>
            </div>
        </Notice>
    );
}
