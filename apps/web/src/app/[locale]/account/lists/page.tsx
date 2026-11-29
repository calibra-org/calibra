import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { PageHeader } from "#/components/ui/misc";
import { ListsManager } from "#/components/wishlist/lists-manager";
import { getWishlists } from "#/lib/data";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("wishlist");
    return { title: t("myLists"), robots: { index: false } };
}

/** The shopper's lists: favourites (the heart) and named lists, with counts. */
export default async function ListsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, lists] = await Promise.all([getTranslations("wishlist"), getWishlists()]);
    return (
        <div>
            <PageHeader title={t("myLists")} subtitle={t("myListsBody")} />
            <ListsManager lists={lists} />
        </div>
    );
}
