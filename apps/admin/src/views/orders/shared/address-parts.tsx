import { toPersianDigits } from "@calibra/shared/digits";
import type { Locale } from "@calibra/shared/i18n";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { formatCountry } from "#/lib/format";
import type { AdminOrderAddress } from "#/lib/types";

/**
 * Left-to-right isolate for phone numbers, postcodes and emails. Without it the bidi algorithm
 * moves a leading `+` to the far end of the number inside an RTL paragraph (`989…+`).
 */
export function LtrValue({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <bdi dir="ltr" className={className}>
            {children}
        </bdi>
    );
}

/** Persian digits under `fa` for display-only data typed with Latin digits (`پلاک 46`, postcodes). */
export function localDigits(value: string, locale: Locale): string {
    return locale === "fa" ? toPersianDigits(value) : value;
}

/**
 * Customer-entered text (names, address lines, product names) in a direction-sniffing isolate, so
 * Persian data keeps its RTL word order on the English page and vice versa. `digits` also swaps
 * Latin digits for Persian ones under `fa`; leave it off for product names, where digits are part
 * of a model code.
 */
export function UserText({ value, locale, digits = false }: { value: string; locale?: Locale; digits?: boolean }) {
    return <bdi dir="auto">{digits && locale ? localDigits(value, locale) : value}</bdi>;
}

/** Full name from an address snapshot, isolated as {@link UserText}. */
export function AddressName({ address }: { address: Pick<AdminOrderAddress, "firstName" | "lastName"> }) {
    return <UserText value={[address.firstName, address.lastName].filter(Boolean).join(" ")} />;
}

/**
 * The building number + unit ("پلاک ۱۲، واحد ۳" / "No. 12, Unit 3") of an order address as plain
 * text, or `""` when the shopper gave neither.
 */
export function plaqueUnitText(
    address: Pick<AdminOrderAddress, "plaque" | "unit">,
    locale: Locale,
    t: (key: "plaque" | "unit", values: { value: string }) => string,
): string {
    return [
        address.plaque ? t("plaque", { value: localDigits(address.plaque, locale) }) : null,
        address.unit ? t("unit", { value: localDigits(address.unit, locale) }) : null,
    ]
        .filter((part): part is string => part !== null)
        .join(locale === "fa" ? "، " : ", ");
}

/**
 * The plaque / unit line of an order address, rendered under the street lines everywhere an order
 * address is shown (detail card, preview sheet, packing slip, invoice). Nothing when absent.
 */
export function AddressPlaqueUnit({
    address,
    locale,
    className,
}: {
    address: Pick<AdminOrderAddress, "plaque" | "unit">;
    locale: Locale;
    className?: string;
}) {
    const t = useTranslations("Orders.address");
    const text = plaqueUnitText(address, locale, (key, values) => t(key, values));
    return text ? <span className={className}>{text}</span> : null;
}

/**
 * The locality line of an order address, in natural reading order: province, city, then the
 * postcode and the localized country name. The numeric region FK is never shown — only the
 * snapshotted region text, when there is one.
 */
export function AddressLocality({ address, locale }: { address: AdminOrderAddress; locale: Locale }) {
    const separator = locale === "fa" ? "، " : ", ";
    const place = [address.regionText, address.city].filter((part): part is string => Boolean(part)).join(separator);
    const country = formatCountry(address.country, locale);
    return (
        <>
            <UserText value={place} locale={locale} digits />
            {address.postcode ? (
                <>
                    {place ? " · " : ""}
                    <LtrValue>{localDigits(address.postcode, locale)}</LtrValue>
                </>
            ) : null}
            {country ? `${place || address.postcode ? " · " : ""}${country}` : null}
        </>
    );
}
