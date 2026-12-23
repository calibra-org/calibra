import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getWishlists } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { ListsSkeleton } from "#/templates/bazaar/account/skeleton";
import { rowsHint } from "#/templates/bazaar/cart/count-hint";
import { RememberCount } from "#/templates/bazaar/cart/count-hint-mark";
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
    return (
        <>
            <RememberCount hint={rowsHint("lists")} count={lists.length} />
            <AccountListsView lists={lists} />
        </>
    );
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function ListsPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.lists.generate()} fallback={<ListsSkeleton />}>
            {() => <ListsPageContent {...props} />}
        </ShopperHole>
    );
}
