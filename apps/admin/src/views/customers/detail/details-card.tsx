"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { formatCountry, formatDate, formatDateTime, formatOrderNumber, formatRelativeTime } from "#/lib/format";
import type { AdminCustomer } from "#/lib/types";
import { localDigits } from "#/views/orders/shared/address-parts";

import { useChannelLabel } from "./customer-actions";

/** «جزئیات» (§4.B): the record's read-mostly facts, the id copyable. */
export function CustomerDetailsCard({ customer, locale }: { customer: AdminCustomer; locale: Locale }) {
    const t = useTranslations("Customers.detail");
    const channelLabel = useChannelLabel();
    return (
        <RecordCard title={t("detailsCard")}>
            <KeyValueList>
                <KeyValue label={t("facts.id")} value={formatOrderNumber(customer.id, locale)} copy={String(customer.id)} />
                <KeyValue label={t("summary.channel")} value={channelLabel(customer.acquisitionChannel)} />
                <KeyValue
                    label={t("facts.lastSeen")}
                    value={customer.lastSeenAt === null ? null : formatRelativeTime(customer.lastSeenAt, locale)}
                    title={customer.lastSeenAt === null ? undefined : formatDateTime(customer.lastSeenAt, locale)}
                />
                <KeyValue label={t("summary.createdAt")} value={formatDate(customer.createdAt, locale)} />
                <KeyValue label={t("summary.country")} value={formatCountry(customer.countryDefault, locale)} />
                {customer.nationalId !== null && (
                    <KeyValue
                        label={t("summary.nationalId")}
                        value={<bdi dir="ltr">{localDigits(customer.nationalId, locale)}</bdi>}
                        copy={customer.nationalId}
                    />
                )}
                {customer.companyName !== null && <KeyValue label={t("summary.company")} value={customer.companyName} />}
            </KeyValueList>
        </RecordCard>
    );
}
