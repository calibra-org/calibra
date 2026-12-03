import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { PersonalInfo } from "#/components/account/personal-info";
import { getProfile } from "#/lib/account-data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("personal");
    return { title: t("title"), robots: { index: false } };
}

/** Personal info — every field edited on its own, like Digikala's «اطلاعات حساب کاربری». */
async function ProfilePageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, profile] = await Promise.all([getTranslations("personal"), getProfile()]);
    if (!profile) notFound();
    return (
        <section className="rounded-xl border border-border bg-surface p-4 sm:p-6">
            <h1 className="mb-6 text-xl font-extrabold text-foreground">{t("title")}</h1>
            <PersonalInfo profile={profile} />
        </section>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function ProfilePage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.profile.generate()} fallback={<AccountSkeleton />}>
            {() => <ProfilePageContent {...props} />}
        </ShopperHole>
    );
}
