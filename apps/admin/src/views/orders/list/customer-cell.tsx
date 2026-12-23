"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { useCustomerDisplay } from "#/components/CustomerDisplayName";
import { DataGridCellEntity } from "#/components/ui/data-grid/cells";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "#/components/ui/hover-card";
import { formatPhone, orderCustomerIdentity } from "#/lib/customer-display";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { AdminOrder } from "#/lib/types";

/**
 * Orders-list customer cell: the entity cell, the buyer's name (or the order's recipient) at 500 over
 * the muted phone, with no avatar; a hover card adds the full contact and the link to the customer.
 */
export function OrderCustomerCell({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.list");
    const samples = useTranslations("Samples");
    const locale = useLocale() as Locale;
    const identity = orderCustomerIdentity(order);
    const display = useCustomerDisplay()(identity);
    const phone = identity.phone ? formatPhone(identity.phone, locale) : "";
    const email = identity.email ?? "";
    /**
     * The grid never promotes a contact to the name (CELLS.md kind 3): a nameless buyer shows the
     * muted «بی‌نام» over the phone (else the email), and a guest checkout gets the one «مهمان» label.
     */
    const named = display.source === "name" || display.source === "recipient";
    const contact = phone || email;
    const rowLabel = () => {
        if (order.isSample === true) return samples("label");
        return order.isGuest ? t("guest") : undefined;
    };
    return (
        <HoverCard>
            <HoverCardTrigger
                render={
                    <button type="button" className="flex w-full min-w-0 select-text text-start">
                        <DataGridCellEntity
                            name={named ? display.text : null}
                            label={rowLabel()}
                            secondary={
                                contact.length > 0 ? (
                                    <bdi dir="ltr" className="tabular-nums [text-align:match-parent]">
                                        {contact}
                                    </bdi>
                                ) : undefined
                            }
                        />
                    </button>
                }
            />
            <HoverCardContent className="w-64">
                <div className="flex flex-col gap-1.5 text-meta">
                    <p className="font-medium text-ui">
                        <bdi dir={display.ltr ? "ltr" : "auto"}>{display.text}</bdi>
                    </p>
                    {phone.length > 0 && phone !== display.text && (
                        <p className="text-muted-foreground tabular-nums">
                            <bdi dir="ltr">{phone}</bdi>
                        </p>
                    )}
                    {email.length > 0 && email !== display.text && (
                        <p className="break-all text-muted-foreground">
                            <bdi dir="ltr">{email}</bdi>
                        </p>
                    )}
                    {order.customerId !== null ? (
                        <Link
                            prefetch={false}
                            href={routes.customers.detail.generate({ id: order.customerId }) as never}
                            className="text-link hover:underline"
                        >
                            {t("openCustomer")}
                        </Link>
                    ) : (
                        <span className="text-muted-foreground">{t("guest")}</span>
                    )}
                </div>
            </HoverCardContent>
        </HoverCard>
    );
}
