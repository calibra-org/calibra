"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import {
    type CustomerDisplay,
    type CustomerDisplayLabels,
    type CustomerIdentity,
    formatPhone,
    resolveCustomerDisplay,
} from "#/lib/customer-display";
import { cn } from "#/lib/utils";

/** The locale-bound labels + resolver, for call sites that need the plain string (titles, search rows). */
export function useCustomerDisplay(): (identity: CustomerIdentity) => CustomerDisplay {
    const t = useTranslations("Common.customerName");
    const locale = useLocale() as Locale;
    const labels: CustomerDisplayLabels = { guest: t("guest"), unnamed: t("unnamed") };
    return (identity) => resolveCustomerDisplay(identity, locale, labels);
}

/**
 * The contact to show under a customer's name: the email, else the phone (formatted), skipping the
 * one the name line already shows. LTR-isolated; renders nothing when there is none.
 */
export function CustomerContact({ identity, className }: CustomerDisplayNameProps) {
    const locale = useLocale() as Locale;
    const display = useCustomerDisplay()(identity);
    const phone = identity.phone ? formatPhone(identity.phone, locale) : "";
    const value = [identity.email ?? "", phone].find((candidate) => candidate.length > 0 && candidate !== display.text);
    if (value === undefined) return null;
    return (
        <bdi dir="ltr" title={value} className={cn("tabular-nums", className)}>
            {value}
        </bdi>
    );
}

interface CustomerDisplayNameProps {
    identity: CustomerIdentity;
    className?: string;
}

/**
 * Who placed an order / who a customer is, through the shared chain (name → recipient → phone →
 * email → «مشتری بدون نام», or «مهمان» only for a guest checkout). Names sit in a direction-sniffing
 * isolate; a phone or email sits in an LTR isolate so a leading `+` never moves in RTL; the two
 * fallbacks render muted.
 */
export function CustomerDisplayName({ identity, className }: CustomerDisplayNameProps) {
    const display = useCustomerDisplay()(identity);
    const muted = display.source === "guest" || display.source === "unnamed";
    return (
        <bdi dir={display.ltr ? "ltr" : "auto"} className={cn(muted && "text-muted-foreground", className)}>
            {display.text}
        </bdi>
    );
}
