import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { MarketingCollectionsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("collections");

/** Marketing → Collections: server shell that sets the locale and hands over to the client view. */
export default async function CollectionsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <MarketingCollectionsScreen />;
}
