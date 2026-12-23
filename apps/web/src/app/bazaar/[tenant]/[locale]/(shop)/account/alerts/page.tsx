import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getProductAlerts } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { AlertsSkeleton } from "#/templates/bazaar/account/skeleton";
import { rowsHint } from "#/templates/bazaar/cart/count-hint";
import { RememberCount } from "#/templates/bazaar/cart/count-hint-mark";
import { AccountAlertsView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("alerts");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/alerts` (bazaar): back-in-stock and price-drop alerts. */
async function AlertsPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const alerts = await getProductAlerts(1);
    return (
        <>
            <RememberCount hint={rowsHint("alerts")} count={alerts.data.length} />
            <AccountAlertsView alerts={alerts.data} />
        </>
    );
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function AlertsPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.alerts.generate()} fallback={<AlertsSkeleton />}>
            {() => <AlertsPageContent {...props} />}
        </ShopperHole>
    );
}
