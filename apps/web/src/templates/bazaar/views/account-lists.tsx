import { Heart } from "lucide-react";
import { useTranslations } from "next-intl";

import { toCardProduct } from "#/lib/client/card-product";
import type { PaginationMeta, Wishlist, WishlistItem } from "#/lib/data";
import { routes } from "#/lib/routes";

import { ListItemActions, ListsManager } from "../account/lists";
import { AccountPage } from "../account/parts";
import { EmptySuggestions } from "../product/empty-suggestions";
import { ProductCard } from "../product/product-card";
import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { ChevronBack } from "../ui/layout";
import { Pager } from "../ui/pager";

import { ACCOUNT_GRID, ACCOUNT_GRID_CELL } from "./account-simple";

/** `/account/lists`: favourites and named lists. */
export function AccountListsView({ lists }: { lists: Wishlist[] }) {
    const t = useTranslations("wishlist");
    return (
        <AccountPage title={t("myLists")} subtitle={t("myListsBody")}>
            <ListsManager lists={lists} />
        </AccountPage>
    );
}

/**
 * `/account/lists/[id]`: one list's products as live cards (today's price, stock, quick add, heart)
 * with move-to-list and remove under each, paginated.
 */
export function AccountListView({
    list,
    lists,
    items,
    page,
}: {
    list: Wishlist;
    lists: Wishlist[];
    items: { data: WishlistItem[]; meta: PaginationMeta };
    page: number;
}) {
    const t = useTranslations("wishlist");
    const th = useTranslations("bazaar.catalog");
    const products = items.data.flatMap((item) => (item.product ? [item.product] : []));
    return (
        <AccountPage
            title={list.name}
            actions={
                <ButtonLink
                    href={routes.account.lists.generate()}
                    variant="ghost"
                    size="sm"
                    iconStart={<ChevronBack />}
                    className="max-lg:hidden"
                >
                    {t("allLists")}
                </ButtonLink>
            }
        >
            {products.length === 0 ? (
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState
                        icon={Heart}
                        title={t("emptyList")}
                        body={t("emptyListBody")}
                        action={<ButtonLink href={routes.products.generate()}>{t("browse")}</ButtonLink>}
                    />
                    <div className="px-4 pb-4">
                        <EmptySuggestions bestTitle={th("popularNow")} newestTitle={th("newestProducts")} />
                    </div>
                </div>
            ) : (
                <ul className={ACCOUNT_GRID}>
                    {products.map((product) => (
                        <li key={product.id} className={`${ACCOUNT_GRID_CELL} flex flex-col`} data-testid="list-item">
                            <div className="flex-1">
                                <ProductCard product={toCardProduct(product)} variant="grid" showHeart={!list.is_default} />
                            </div>
                            <ListItemActions
                                listId={list.id}
                                isDefault={list.is_default}
                                productId={product.id}
                                productName={product.name ?? ""}
                                lists={lists}
                            />
                        </li>
                    ))}
                </ul>
            )}
            <Pager
                page={page}
                lastPage={items.meta.lastPage}
                hrefFor={(next) => routes.account.list.generate({ id: list.id }, { page: next })}
            />
        </AccountPage>
    );
}
