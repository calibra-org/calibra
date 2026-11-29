import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CheckoutForm } from "#/components/checkout/checkout-form";
import { PageHeader } from "#/components/ui/misc";
import { localMobile } from "#/lib/address";
import { type CustomerAddress, getAddresses, getMe, getPaymentMethods, getRegions, loadCart } from "#/lib/data";
import { devSmsInboxUrl } from "#/lib/dev";
import { redirect } from "#/lib/i18n/navigation";
import { deliverTo } from "#/lib/session";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("checkout");
    return { title: t("title"), robots: { index: false } };
}

/**
 * Checkout. A signed-in shopper with saved addresses lands with one preselected (the header's
 * deliver-to choice, else the last used, else the default) and types nothing; others get the smart
 * address form — a guest's province / city from the deliver-to picker is prefilled. An empty cart
 * sends the shopper back to the cart page.
 */
export default async function CheckoutPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, cart, me, regions, methods, chosen] = await Promise.all([
        getTranslations("checkout"),
        loadCart(),
        getMe(),
        getRegions(),
        getPaymentMethods(),
        deliverTo(),
    ]);
    if (!cart || cart.items.length === 0) redirect({ href: "/cart", locale });
    let addresses: CustomerAddress[] = [];
    if (me) {
        try {
            addresses = await getAddresses();
        } catch {
            addresses = [];
        }
    }
    const phone = me?.customer?.phone ?? "";
    const owner = me
        ? {
              firstName: me.customer?.first_name ?? "",
              lastName: me.customer?.last_name ?? "",
              phone: phone ? localMobile(phone) : "",
          }
        : null;
    return (
        <div>
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <CheckoutForm
                initialCart={cart!}
                regions={regions}
                methods={methods}
                addresses={addresses}
                owner={owner}
                signedInAs={me ? (phone ? localMobile(phone) : (me.user.email ?? "")) : null}
                preferredAddressId={chosen.addressId}
                guestDestination={
                    chosen.regionId ? { regionId: chosen.regionId, cityId: chosen.cityId, cityName: chosen.cityName } : null
                }
                devInboxUrl={devSmsInboxUrl()}
            />
        </div>
    );
}
