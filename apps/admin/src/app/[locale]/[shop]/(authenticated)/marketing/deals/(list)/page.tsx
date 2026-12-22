import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { MarketingDealsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("deals");

/** Marketing → Deals: server shell that sets the locale and hands over to the client view. */
export default async function DealsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <MarketingDealsScreen />;
}
