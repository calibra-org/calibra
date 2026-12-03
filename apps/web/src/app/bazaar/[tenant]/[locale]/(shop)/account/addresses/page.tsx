import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { localMobile } from "#/lib/address";
import { getAddresses, getMe, getRegions } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { AccountSkeleton } from "#/templates/bazaar/account/skeleton";
import { AccountAddressesView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("addresses"), robots: { index: false } };
}

/** `/account/addresses` (bazaar): the address book. */
async function AddressesPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [addresses, regions, me] = await Promise.all([getAddresses(), getRegions(), getMe()]);
    const phone = me?.customer?.phone ?? "";
    const owner = me
        ? {
              firstName: me.customer?.first_name ?? "",
              lastName: me.customer?.last_name ?? "",
              phone: phone ? localMobile(phone) : "",
          }
        : null;
    return <AccountAddressesView addresses={addresses} regions={regions} owner={owner} />;
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function AddressesPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.addresses.generate()} fallback={<AccountSkeleton />}>
            {() => <AddressesPageContent {...props} />}
        </ShopperHole>
    );
}
