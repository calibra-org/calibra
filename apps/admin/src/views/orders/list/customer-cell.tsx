"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { useCustomerDisplay } from "#/components/CustomerDisplayName";
import { Badge } from "#/components/ui/badge";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "#/components/ui/hover-card";
import { formatPhone, orderCustomerIdentity } from "#/lib/customer-display";
import { Link } from "#/lib/i18n/navigation";
import type { AdminOrder } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * Orders-list customer cell: the shared display name (name → recipient → phone → email →
 * «مشتری بدون نام»; «مهمان» only for a guest checkout) over a muted contact line, with a hover card
 * that adds the full contact and the link to the customer.
 */
export function OrderCustomerCell({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.list");
    const locale = useLocale() as Locale;
    const identity = orderCustomerIdentity(order);
    const display = useCustomerDisplay()(identity);
    const phone = identity.phone ? formatPhone(identity.phone, locale) : "";
    const email = identity.email ?? "";
    /** The secondary line shows the first contact the name line isn't already showing. */
    const secondary = [phone, email].find((value) => value.length > 0 && value !== display.text) ?? "";
    const muted = display.source === "guest" || display.source === "unnamed";
    return (
        <HoverCard>
            <HoverCardTrigger
                render={
                    <button type="button" className="flex w-full min-w-0 flex-col text-start">
                        <span className="flex min-w-0 items-center gap-1.5">
                            <bdi
                                dir={display.ltr ? "ltr" : "auto"}
                                className={cn(
                                    "block truncate font-medium text-sm hover:underline [text-align:match-parent]",
                                    muted && "text-muted-foreground",
                                )}
                            >
                                {display.text}
                            </bdi>
                            {order.isGuest && display.source !== "guest" && (
                                <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[0.625rem]">
                                    {t("guest")}
                                </Badge>
                            )}
                        </span>
                        {secondary.length > 0 && (
                            <bdi
                                dir="ltr"
                                className="block truncate text-muted-foreground text-xs tabular-nums [text-align:match-parent]"
                            >
                                {secondary}
                            </bdi>
                        )}
                    </button>
                }
            />
            <HoverCardContent className="w-64">
                <div className="flex flex-col gap-1.5 text-xs">
                    <p className="font-medium text-sm">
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
                            href={`/customers/${order.customerId}` as never}
                            className="text-primary hover:underline"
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
