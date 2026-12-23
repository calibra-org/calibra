import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { parsePage } from "#/lib/account-orders";
import { getWishlistItems, getWishlists } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { ListSkeleton } from "#/templates/bazaar/account/skeleton";
import { rowsHint } from "#/templates/bazaar/cart/count-hint";
import { RememberCount } from "#/templates/bazaar/cart/count-hint-mark";
import { AccountListView } from "#/templates/bazaar/views/account-lists";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
    const [{ id }, t] = await Promise.all([params, getTranslations("wishlist")]);
    const list = (await getWishlists().catch(() => [])).find((row) => String(row.id) === id);
    return { title: list?.name || t("myLists"), robots: { index: false } };
}

/** `/account/lists/[id]` (bazaar): one list's products. */
async function ListPageContent({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string; id: string }>;
    searchParams: Promise<{ page?: string }>;
}) {
    const [{ locale, id }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const listId = Number(id);
    if (!Number.isInteger(listId) || listId <= 0) notFound();
    const page = parsePage(query.page);
    const [lists, items] = await Promise.all([getWishlists(), getWishlistItems(listId, page)]);
    const list = lists.find((row) => row.id === listId);
    if (!list || !items) notFound();
    return (
        <>
            <RememberCount hint={rowsHint("list")} count={items.data.length} />
            <AccountListView list={list} lists={lists} items={items} page={page} />
        </>
    );
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function ListPage(props: {
    params: Promise<{ locale: string; id: string }>;
    searchParams: Promise<{ page?: string }>;
}) {
    return (
        <ShopperHole returnTo={props.params.then(({ id }) => routes.account.list.generate({ id }))} fallback={<ListSkeleton />}>
            {() => <ListPageContent {...props} />}
        </ShopperHole>
    );
}
