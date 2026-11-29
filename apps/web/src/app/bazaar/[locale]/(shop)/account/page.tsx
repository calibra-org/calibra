import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { loadAccountOverview } from "#/lib/page-models/account";
import { AccountOverviewView } from "#/templates/bazaar/views/account-overview";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("title"), robots: { index: false } };
}

/** `/account` (bazaar): the overview — counters, waiting reviews, the menu on phones, recently viewed. */
export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const data = await loadAccountOverview();
    return <AccountOverviewView data={data} />;
}
