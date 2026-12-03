import { BellRing } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { AlertList } from "#/components/account/alert-list";
import { EmptyState, PageHeader } from "#/components/ui/misc";
import { getProductAlerts } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("alerts");
    return { title: t("title"), robots: { index: false } };
}

/** "اطلاع‌رسانی‌ها": back-in-stock and price-drop alerts the shopper asked for. */
async function AlertsPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, alerts] = await Promise.all([getTranslations("alerts"), getProductAlerts(1)]);
    return (
        <div>
            <PageHeader title={t("title")} subtitle={t("pageBody")} />
            {alerts.data.length === 0 ? (
                <EmptyState icon={<BellRing aria-hidden="true" />} title={t("empty")} body={t("emptyBody")} />
            ) : (
                <AlertList alerts={alerts.data} />
            )}
        </div>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function AlertsPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.alerts.generate()} fallback={<AccountSkeleton />}>
            {() => <AlertsPageContent {...props} />}
        </ShopperHole>
    );
}
