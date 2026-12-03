"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { EmptyState } from "#/components/empty-state";
import { CopyButton } from "#/components/record/copy-field";
import { RecordCard } from "#/components/record/record-card";
import { StatusBadge } from "#/components/StatusBadge";
import { formatPhone } from "#/lib/customer-display";
import { formatCountry } from "#/lib/format";
import type { AdminCustomerAddress, AdminCustomer } from "#/lib/types";
import { AddressPlaqueUnit, localDigits, UserText } from "#/views/orders/shared/address-parts";

/** The address as one copyable line («تهران، خیابان ولیعصر، پلاک ۱۲ · ۱۹۶۵۸۴۳۳۱۱»). */
export function addressText(address: AdminCustomerAddress, locale: Locale): string {
    const separator = locale === "fa" ? "، " : ", ";
    return [
        address.regionText,
        address.city,
        address.addressLine1,
        address.addressLine2,
        address.plaque,
        address.unit,
        address.postcode,
        formatCountry(address.country, locale),
    ]
        .filter((part): part is string => typeof part === "string" && part.trim() !== "")
        .join(separator);
}

/**
 * «آدرس‌ها» (§4.B): every saved address, the default first, each with its label, the recipient,
 * the lines, the locality and a copy button. Read-only here: shoppers keep their own address book.
 */
export function CustomerAddressesCard({ customer, locale }: { customer: AdminCustomer; locale: Locale }) {
    const t = useTranslations("Customers.detail.addressesCard");
    const addresses = customer.addresses;
    return (
        <RecordCard title={t("title")}>
            {addresses.length === 0 ? (
                <EmptyState illustration="location" title={t("empty")} />
            ) : (
                <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {addresses.map((address) => (
                        <AddressItem key={address.id} address={address} locale={locale} />
                    ))}
                </ul>
            )}
        </RecordCard>
    );
}

function AddressItem({ address, locale }: { address: AdminCustomerAddress; locale: Locale }) {
    const t = useTranslations("Customers.detail.addressesCard");
    const separator = locale === "fa" ? "، " : ", ";
    const name = [address.firstName, address.lastName].filter(Boolean).join(" ");
    const label =
        address.labelKind === "other" && address.label.trim() !== ""
            ? address.label
            : address.labelKind !== null
              ? t(`label.${address.labelKind}`)
              : address.label.trim() || null;
    const place = [address.regionText, address.city].filter((part): part is string => Boolean(part)).join(separator);
    const country = formatCountry(address.country, locale);
    return (
        <li className="flex min-w-0 flex-col gap-1 rounded-md bg-inset p-3 text-ui">
            <div className="flex min-h-6 items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{label ?? t("untitled")}</span>
                {address.isDefault && (
                    <StatusBadge tone="neutral" dot={false}>
                        {t("default")}
                    </StatusBadge>
                )}
                <CopyButton value={addressText(address, locale)} label={t("copy")} />
            </div>
            {name !== "" && (
                <span className="text-foreground">
                    <UserText value={name} />
                </span>
            )}
            <span className="text-foreground">
                <UserText
                    value={[address.addressLine1, address.addressLine2].filter(Boolean).join(separator)}
                    locale={locale}
                    digits
                />
            </span>
            <AddressPlaqueUnit address={address} locale={locale} className="text-foreground" />
            <span className="text-muted-foreground">
                <UserText value={place} locale={locale} digits />
                {address.postcode ? (
                    <>
                        {place ? " · " : ""}
                        <bdi dir="ltr">{localDigits(address.postcode, locale)}</bdi>
                    </>
                ) : null}
                {country ? ` · ${country}` : null}
            </span>
            {address.phone ? (
                <span className="text-muted-foreground tabular-nums">
                    <bdi dir="ltr">{formatPhone(address.phone, locale)}</bdi>
                </span>
            ) : null}
        </li>
    );
}
