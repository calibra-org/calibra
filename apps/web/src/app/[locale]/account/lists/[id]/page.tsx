import { Heart } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { GRID_CLASS } from "#/components/product/product-card";
import { buttonClass } from "#/components/ui/button";
import { EmptyState, PageHeader } from "#/components/ui/misc";
import { ListItemCard } from "#/components/wishlist/list-item-card";
import { getWishlistItems, getWishlists } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
    const [{ id }, t] = await Promise.all([params, getTranslations("wishlist")]);
    const list = (await getWishlists().catch(() => [])).find((row) => String(row.id) === id);
    return { title: list?.name || t("myLists"), robots: { index: false } };
}

/** One list's products with today's price and stock, add to cart, move and remove. */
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
    const page = Math.max(1, Number(query.page) || 1);
    const [t, lists, items] = await Promise.all([getTranslations("wishlist"), getWishlists(), getWishlistItems(listId, page)]);
    const list = lists.find((row) => row.id === listId);
    if (!list || !items) notFound();
    const products = items.data.filter((item) => item.product !== null);
    return (
        <div>
            <PageHeader
                title={list.name}
                subtitle={
                    <Link href={routes.account.lists.generate()} className="font-semibold text-accent-ink hover:underline">
                        {t("allLists")}
                    </Link>
                }
            />
            {products.length === 0 ? (
                <EmptyState
                    icon={<Heart aria-hidden="true" />}
                    title={t("emptyList")}
                    body={t("emptyListBody")}
                    action={
                        <Link href={routes.products.generate()} className={buttonClass("primary")}>
                            {t("browse")}
                        </Link>
                    }
                />
            ) : (
                <ul className={GRID_CLASS}>
                    {products.map((item) => (
                        <li key={item.id} className="min-w-0">
                            <ListItemCard listId={listId} product={item.product!} lists={lists} />
                        </li>
                    ))}
                </ul>
            )}
            {items.meta.lastPage > 1 ? (
                <nav className="mt-8 flex justify-center gap-2" aria-label={t("pages")}>
                    {page > 1 ? (
                        <Link
                            href={routes.account.list.generate({ id: listId }, { page: page - 1 })}
                            className={buttonClass("outline", "sm")}
                        >
                            {t("prev")}
                        </Link>
                    ) : null}
                    {page < items.meta.lastPage ? (
                        <Link
                            href={routes.account.list.generate({ id: listId }, { page: page + 1 })}
                            className={buttonClass("outline", "sm")}
                        >
                            {t("next")}
                        </Link>
                    ) : null}
                </nav>
            ) : null}
        </div>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function ListPage(props: {
    params: Promise<{ locale: string; id: string }>;
    searchParams: Promise<{ page?: string }>;
}) {
    return (
        <ShopperHole
            returnTo={props.params.then(({ id }) => routes.account.list.generate({ id }))}
            fallback={<AccountSkeleton />}
        >
            {() => <ListPageContent {...props} />}
        </ShopperHole>
    );
}
