import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AddressBook } from "#/components/account/address-book";
import { PageHeader } from "#/components/ui/misc";
import { localMobile } from "#/lib/address";
import { getAddresses, getMe, getRegions } from "#/lib/data";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("addresses"), robots: { index: false } };
}

export default async function AddressesPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, addresses, regions, me] = await Promise.all([getTranslations("account"), getAddresses(), getRegions(), getMe()]);
    const phone = me?.customer?.phone ?? "";
    const owner =
        me?.customer?.first_name || phone
            ? {
                  firstName: me?.customer?.first_name ?? "",
                  lastName: me?.customer?.last_name ?? "",
                  phone: phone ? localMobile(phone) : "",
              }
            : null;
    return (
        <div>
            <PageHeader title={t("addresses")} />
            <AddressBook addresses={addresses} regions={regions} owner={owner} />
        </div>
    );
}
