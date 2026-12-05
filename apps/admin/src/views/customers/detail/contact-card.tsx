"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { CopyButton } from "#/components/record/copy-field";
import { RecordCard } from "#/components/record/record-card";
import { IconButton, Anchor } from "#/components/ui/button";
import { Mail, MessageSquare, Phone } from "#/icons";
import { formatPhone, phoneHref } from "#/lib/customer-display";
import type { AdminCustomer } from "#/lib/types";

/**
 * The lead card «تماس» (§4.B): how to reach this person, one tap away on a phone. The phone calls,
 * copies or opens an SMS; the email opens the mail app or copies.
 */
export function ContactCard({ customer, locale }: { customer: AdminCustomer; locale: Locale }) {
    const t = useTranslations("Customers.detail.contact");
    const hasPhone = customer.phone.trim() !== "";
    const hasEmail = customer.email.trim() !== "";
    return (
        <RecordCard title={t("title")}>
            {!hasPhone && !hasEmail ? (
                <p className="text-muted-foreground text-ui">{t("none")}</p>
            ) : (
                <ul className="-my-1 flex flex-col divide-y divide-border-subtle">
                    {hasPhone && (
                        <li className="flex min-w-0 items-center gap-2 py-1.5">
                            <Phone aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                            <a
                                href={phoneHref(customer.phone)}
                                className="min-w-0 flex-1 truncate text-link text-ui tabular-nums hover:underline"
                            >
                                <bdi dir="ltr">{formatPhone(customer.phone, locale)}</bdi>
                            </a>
                            <IconButton
                                tooltip={false}
                                size="xs"
                                variant="ghost"
                                aria-label={t("sms")}
                                title={t("sms")}
                                render={<Anchor href={`sms:${customer.phone}`} />}
                            >
                                <MessageSquare aria-hidden="true" />
                            </IconButton>
                            <CopyButton value={customer.phone} label={t("copyPhone")} />
                        </li>
                    )}
                    {hasEmail && (
                        <li className="flex min-w-0 items-center gap-2 py-1.5">
                            <Mail aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                            <a
                                href={`mailto:${customer.email}`}
                                className="min-w-0 flex-1 truncate text-link text-ui hover:underline"
                                title={customer.email}
                            >
                                <bdi dir="ltr">{customer.email}</bdi>
                            </a>
                            <CopyButton value={customer.email} label={t("copyEmail")} />
                        </li>
                    )}
                </ul>
            )}
        </RecordCard>
    );
}
