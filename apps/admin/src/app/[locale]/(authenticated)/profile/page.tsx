import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ProfileView } from "#/views/profile/profile-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Profile" });
    return { title: t("title") };
}

export default async function ProfilePage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ProfileView />;
}
