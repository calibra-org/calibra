import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { AddressBook } from "#/components/account/address-book";
import { PageHeader } from "#/components/ui/misc";
import { localMobile } from "#/lib/address";
import { getAddresses, getMe, getRegions } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("addresses"), robots: { index: false } };
}

async function AddressesPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, addresses, regions, me] = await Promise.all([getTranslations("account"), getAddresses(), getRegions(), getMe()]);
    const phone = me?.customer?.phone ?? "";
    /** Always set for a signed-in shopper: a nameless profile is asked for its name once, in the form. */
    const owner =
        me !== null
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

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function AddressesPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.addresses.generate()} fallback={<AccountSkeleton />}>
            {() => <AddressesPageContent {...props} />}
        </ShopperHole>
    );
}
