"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { ArrowStart, Printer } from "#/icons";
import { formatCountry } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useBranding } from "#/lib/queries/branding";
import { useGeneralSettings } from "#/lib/queries/general-settings";
import { routes } from "#/lib/routes";
import { LtrValue, UserText } from "#/views/orders/shared/address-parts";

/**
 * On-screen bar above the paper on both print views: back to the order on the start side, Print on
 * the end side. Hidden by the views' `@media print` rule through `no-print`.
 */
export function PrintToolbar({ orderId }: { orderId: number }) {
    const t = useTranslations("Orders.print");
    return (
        <div className="no-print flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" asChild>
                <Link href={routes.orders.detail.generate({ id: orderId }) as never}>
                    <ArrowStart aria-hidden="true" />
                    {t("backToOrder")}
                </Link>
            </Button>
            <Button variant="primary" size="sm" onClick={() => window.print()}>
                <Printer aria-hidden="true" />
                {t("print")}
            </Button>
        </div>
    );
}

/** Store identity (logo, name, address) from the Branding and General settings — the seller block of both print views. */
export function SellerBlock({ locale }: { locale: Locale }) {
    const { data: branding } = useBranding();
    const { data: general } = useGeneralSettings();
    const address = general?.store_address;
    const separator = locale === "fa" ? "، " : ", ";
    const line = address
        ? [address.address_1, address.address_2, address.city, formatCountry(address.country, locale)]
              .filter((part): part is string => Boolean(part))
              .join(separator)
        : "";
    if (!branding?.name && line === "") return null;
    return (
        <div className="flex items-center gap-3">
            {branding?.logo?.url ? (
                // oxlint-disable-next-line nextjs/no-img-element -- printed store logo from the media CDN; next/image adds nothing on a print sheet
                <img src={branding.logo.url} alt="" className="size-12 rounded object-contain" />
            ) : null}
            <div className="flex flex-col text-sm">
                {branding?.name ? <span className="font-semibold text-base">{branding.name}</span> : null}
                {line !== "" ? (
                    <span className="text-black/70">
                        <UserText value={line} locale={locale} digits />
                    </span>
                ) : null}
                {address?.postcode ? (
                    <span className="text-black/70">
                        <LtrValue>{address.postcode}</LtrValue>
                    </span>
                ) : null}
            </div>
        </div>
    );
}
