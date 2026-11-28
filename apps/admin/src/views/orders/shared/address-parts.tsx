import type { Locale } from "@calibra/shared/i18n";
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
            {place}
            {address.postcode ? (
                <>
                    {place ? " · " : ""}
                    <LtrValue>{address.postcode}</LtrValue>
                </>
            ) : null}
            {country ? `${place || address.postcode ? " · " : ""}${country}` : null}
        </>
    );
}
