import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ShopperHole } from "#/lib/live-hole";
import { loadAccountOverview } from "#/lib/page-models/account";
import { routes } from "#/lib/routes";
import { OverviewSkeleton } from "#/templates/bazaar/account/skeleton";
import { rowsHint } from "#/templates/bazaar/cart/count-hint";
import { RememberCount } from "#/templates/bazaar/cart/count-hint-mark";
import { AccountOverviewView } from "#/templates/bazaar/views/account-overview";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("title"), robots: { index: false } };
}

/** `/account` (bazaar): the overview — counters, waiting reviews, the menu on phones, recently viewed. */
async function AccountPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const data = await loadAccountOverview();
    return (
        <>
            <RememberCount hint={rowsHint("recent")} count={data.recentOrders.length} />
            <RememberCount hint={rowsHint("awaiting")} count={data.awaiting.length} />
            <AccountOverviewView data={data} />
        </>
    );
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function AccountPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.overview.generate()} fallback={<OverviewSkeleton />}>
            {() => <AccountPageContent {...props} />}
        </ShopperHole>
    );
}
