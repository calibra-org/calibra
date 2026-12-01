"use client";

import type { Locale } from "@raayti/shared/i18n";

import { CustomerDisplayName } from "#/components/CustomerDisplayName";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { customerRecordIdentity, formatPhone, phoneHref } from "#/lib/customer-display";
import { formatRelativeTime } from "#/lib/format";
import type { AdminCustomer } from "#/lib/types";
import { localDigits } from "#/views/orders/shared/address-parts";

interface DetailHeaderProps {
    customer: AdminCustomer;
    locale: Locale;
    t: (key: string, values?: Record<string, string | number>) => string;
    statusT: (key: string) => string;
}

/** One status, one tone (spec §6.7): active is success here exactly as on payments and deals. */
const STATUS_TONE: Record<string, StatusTone> = { active: "success", suspended: "danger" };

/**
 * Customer detail header on the shared {@link PageHeader} (spec §4.5): the name as the title, a back
 * arrow to the list, one status pill, and a single subtitle line — member since, then the contacts
 * (national ID, email, phone with Persian digits), separated by middots. No avatar in the h1.
 */
export function DetailHeader({ customer, locale, t, statusT }: DetailHeaderProps) {
    const memberSince = formatRelativeTime(customer.createdAt, locale);
    const tone = customer.hasAccount ? (STATUS_TONE[customer.status] ?? "neutral") : "neutral";
    /** A nameless customer is titled by their contact, so the subtitle never repeats it. */
    const named = customer.firstName.trim().length > 0 || customer.lastName.trim().length > 0;
    const parts = [
        <span key="since">{t("detail.subtitle", { since: memberSince })}</span>,
        customer.nationalId !== null ? (
            <span key="nid">
                {t("table.nationalId")} <bdi dir="ltr">{localDigits(customer.nationalId, locale)}</bdi>
            </span>
        ) : null,
        customer.email && (named || customer.phone) ? (
            <a key="email" href={`mailto:${customer.email}`} className="hover:text-foreground hover:underline">
                <bdi dir="ltr">{customer.email}</bdi>
            </a>
        ) : null,
        customer.phone && named ? (
            <a key="phone" href={phoneHref(customer.phone)} className="tabular-nums hover:text-foreground hover:underline">
                <bdi dir="ltr">{formatPhone(customer.phone, locale)}</bdi>
            </a>
        ) : null,
    ].filter((part) => part !== null);

    return (
        <PageHeader
            title={<CustomerDisplayName identity={customerRecordIdentity(customer)} />}
            back={{ href: "/customers", label: t("detail.backToCustomers") }}
            badges={<StatusBadge tone={tone}>{customer.hasAccount ? statusT(customer.status) : t("guest")}</StatusBadge>}
            subtitle={
                <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    {parts.map((part, index) => (
                        <span key={part.key} className="inline-flex items-center gap-x-1.5">
                            {index > 0 && <span aria-hidden="true">·</span>}
                            {part}
                        </span>
                    ))}
                </span>
            }
        />
    );
}
