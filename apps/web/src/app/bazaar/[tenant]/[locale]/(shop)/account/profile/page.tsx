import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { getProfile } from "#/lib/account-data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { AccountSkeleton } from "#/templates/bazaar/account/skeleton";
import { AccountProfileView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("personal");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/profile` (bazaar): personal info. */
async function ProfilePageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const profile = await getProfile();
    if (!profile) notFound();
    return <AccountProfileView profile={profile} />;
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function ProfilePage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.profile.generate()} fallback={<AccountSkeleton />}>
            {() => <ProfilePageContent {...props} />}
        </ShopperHole>
    );
}
