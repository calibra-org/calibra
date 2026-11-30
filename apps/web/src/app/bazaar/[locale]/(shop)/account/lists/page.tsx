import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getWishlists } from "#/lib/data";
import { AccountListsView } from "#/templates/bazaar/views/account-lists";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("wishlist");
    return { title: t("myLists"), robots: { index: false } };
}

/** `/account/lists` (bazaar): favourites and named lists. */
export default async function ListsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const lists = await getWishlists();
    return <AccountListsView lists={lists} />;
}
