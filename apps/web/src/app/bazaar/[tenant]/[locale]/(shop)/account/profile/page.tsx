import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { getProfile } from "#/lib/account-data";
import { AccountProfileView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("personal");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/profile` (bazaar): personal info. */
export default async function ProfilePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const profile = await getProfile();
    if (!profile) notFound();
    return <AccountProfileView profile={profile} />;
}
