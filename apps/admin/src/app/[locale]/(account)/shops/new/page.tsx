import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireAccountMe } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { NewShopView } from "#/views/shops/new-shop-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "NewShop" });
    return { title: t("title") };
}

/** Self-serve shop creation (`docs/multi-workspace.md` §5.1): a verified phone first, then name and address, capped per account. */
export default async function NewShopPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const { me } = await requireAccountMe(locale);
    return (
        <ClientMessages namespaces={["NewShop", "Profile"]}>
            <NewShopView locale={locale} meter={me.shops} phoneVerified={me.account.phone_verified} phone={me.account.phone} />
        </ClientMessages>
    );
}
