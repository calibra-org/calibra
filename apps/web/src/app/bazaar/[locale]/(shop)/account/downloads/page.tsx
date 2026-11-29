import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getDownloads } from "#/lib/data";
import { AccountDownloadsView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("downloads"), robots: { index: false } };
}

/** `/account/downloads` (bazaar): download grants from digital purchases. */
export default async function DownloadsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const downloads = await getDownloads();
    return <AccountDownloadsView downloads={downloads} />;
}
