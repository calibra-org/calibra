import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CheckoutForm } from "#/components/checkout/checkout-form";
import { PageHeader } from "#/components/ui/misc";
import { redirect } from "#/lib/i18n/navigation";
import { loadCheckout } from "#/lib/page-models/checkout";
import { routes } from "#/lib/routes";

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
    const [t, model] = await Promise.all([getTranslations("checkout"), loadCheckout()]);
    if (!model) return redirect({ href: routes.cart.generate(), locale });
    return (
        <div>
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <CheckoutForm
                initialCart={model.cart}
                regions={model.regions}
                methods={model.methods}
                addresses={model.addresses}
                owner={model.owner}
                signedInAs={model.signedInAs}
                preferredAddressId={model.preferredAddressId}
                guestDestination={model.guestDestination}
                devInboxUrl={model.devInboxUrl}
                guestAutoAccount={model.guestAutoAccount}
            />
        </div>
    );
}
