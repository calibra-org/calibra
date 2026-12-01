"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { CustomerDisplayName } from "#/components/CustomerDisplayName";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Mail, Phone } from "#/icons";
import { formatPhone, orderCustomerIdentity, phoneHref } from "#/lib/customer-display";
import { Link } from "#/lib/i18n/navigation";
import type { AdminOrder } from "#/lib/types";
import { LtrValue } from "#/views/orders/shared/address-parts";

interface CustomerCardProps {
    order: AdminOrder;
    locale: Locale;
}

/**
 * Right-rail customer summary — the shared display name, contact, and a link to the full profile.
 * «مهمان» appears only for a real guest checkout. Renders as a section body (the surrounding chrome
 * comes from {@link DraggableSectionGrid}).
 */
export function CustomerCard({ order, locale }: CustomerCardProps) {
    const t = useTranslations("Orders.detail.customerCard");
    const identity = orderCustomerIdentity(order);
    return (
        <div className="flex flex-col gap-3 text-ui">
            <div className="flex flex-col gap-1">
                <span className="flex items-center gap-2">
                    <CustomerDisplayName identity={identity} className="font-medium" />
                    {order.isGuest && <Badge variant="outline">{t("guest")}</Badge>}
                </span>
                {identity.email && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground text-meta">
                        <Mail className="size-3" aria-hidden="true" />
                        <a href={`mailto:${identity.email}`} className="hover:underline">
                            <LtrValue>{identity.email}</LtrValue>
                        </a>
                    </span>
                )}
                {identity.phone && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground text-meta">
                        <Phone className="size-3" aria-hidden="true" />
                        <a href={phoneHref(identity.phone)} className="tabular-nums hover:underline">
                            <LtrValue>{formatPhone(identity.phone, locale)}</LtrValue>
                        </a>
                    </span>
                )}
            </div>
            {order.customerId !== null ? (
                <Button asChild variant="outline" size="sm" className="self-start">
                    <Link href={`/customers/${order.customerId}` as never}>{t("viewProfile")}</Link>
                </Button>
            ) : null}
        </div>
    );
}
