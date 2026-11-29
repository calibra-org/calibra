import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CheckoutForm } from "#/components/checkout/checkout-form";
import { PageHeader } from "#/components/ui/misc";
import { type CustomerAddress, getAddresses, getMe, getPaymentMethods, getRegions, loadCart } from "#/lib/data";
import { devSmsInboxUrl } from "#/lib/dev";
import { redirect } from "#/lib/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("checkout");
    return { title: t("title"), robots: { index: false } };
}

/**
 * Checkout. Guests can check out directly (the API supports guest orders) or sign in with OTP inline;
 * a signed-in shopper gets their name/phone prefilled and can reuse saved addresses. An empty cart
 * sends the shopper back to the cart page.
 */
export default async function CheckoutPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, cart, me, regions, methods] = await Promise.all([
        getTranslations("checkout"),
        loadCart(),
        getMe(),
        getRegions(),
        getPaymentMethods(),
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
    const defaultAddress = addresses.find((a) => a.is_default) ?? addresses[0];
    return (
        <div>
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <CheckoutForm
                initialCart={cart!}
                regions={regions}
                methods={methods}
                addresses={addresses}
                signedInAs={me ? (me.customer?.phone ?? me.user.email ?? "") : null}
                contact={{
                    firstName: me?.customer?.first_name ?? defaultAddress?.first_name ?? "",
                    lastName: me?.customer?.last_name ?? defaultAddress?.last_name ?? "",
                    phone: me?.customer?.phone ?? defaultAddress?.phone ?? "",
                    email: me?.user.email ?? "",
                }}
                devInboxUrl={devSmsInboxUrl()}
            />
        </div>
    );
}
