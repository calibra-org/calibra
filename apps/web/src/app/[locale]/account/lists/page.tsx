import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { PageHeader } from "#/components/ui/misc";
import { ListsManager } from "#/components/wishlist/lists-manager";
import { getWishlists } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("wishlist");
    return { title: t("myLists"), robots: { index: false } };
}

/** The shopper's lists: favourites (the heart) and named lists, with counts. */
async function ListsPageContent({ params }: { params: Promise<{ locale: string }> }) {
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

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function ListsPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.lists.generate()} fallback={<AccountSkeleton />}>
            {() => <ListsPageContent {...props} />}
        </ShopperHole>
    );
}
