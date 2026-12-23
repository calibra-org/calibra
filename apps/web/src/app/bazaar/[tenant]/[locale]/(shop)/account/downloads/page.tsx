import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getDownloads } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { DownloadsSkeleton } from "#/templates/bazaar/account/skeleton";
import { AccountDownloadsView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("downloads"), robots: { index: false } };
}

/** `/account/downloads` (bazaar): download grants from digital purchases. */
async function DownloadsPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const downloads = await getDownloads();
    return <AccountDownloadsView downloads={downloads} />;
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function DownloadsPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.downloads.generate()} fallback={<DownloadsSkeleton />}>
            {() => <DownloadsPageContent {...props} />}
        </ShopperHole>
    );
}
