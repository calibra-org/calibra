import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getWishlists } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { AccountSkeleton } from "#/templates/bazaar/account/skeleton";
import { AccountListsView } from "#/templates/bazaar/views/account-lists";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("wishlist");
    return { title: t("myLists"), robots: { index: false } };
}

/** `/account/lists` (bazaar): favourites and named lists. */
async function ListsPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const lists = await getWishlists();
    return <AccountListsView lists={lists} />;
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function ListsPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.lists.generate()} fallback={<AccountSkeleton />}>
            {() => <ListsPageContent {...props} />}
        </ShopperHole>
    );
}
