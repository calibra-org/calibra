import { Heart, History, MessageSquareText, Package } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { toCardProduct } from "#/lib/client/card-product";
import { formatNumber } from "#/lib/format";
import type { AccountOverview } from "#/lib/page-models/account";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { AccountNavList } from "../account/nav";
import { OrderCard, OrderCounters } from "../account/orders";
import { AccountIdentity, AccountPage, ItemThumb, Panel } from "../account/parts";
import { ProductRail } from "../product/product-rail";
import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { ChevronForward } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

/** "See all ›" for a panel header. */
function PanelLink({ href, children }: { href: string; children: string }) {
    return (
        <ShopLink
            href={href}
            className={cn(
                "inline-flex items-center gap-0.5 rounded-control px-1 py-1 text-body-sm font-bold text-accent-ink",
                FOCUS_RING,
            )}
        >
            {children}
            <ChevronForward className="size-3.5" />
        </ShopLink>
    );
}

/**
 * Account overview. Phones: identity header → order counters → products waiting for a review → the
 * section menu → recently viewed. Desktop (sidebar beside it): a greeting, the counters card, latest
 * orders, waiting reviews, the lists preview and recently viewed.
 */
export function AccountOverviewView({ data }: { data: AccountOverview }) {
    const t = useTranslations("bazaar.account");
    const th = useTranslations("accountHome");
    const tn = useTranslations("accountNav");
    const tw = useTranslations("wishlist");
    const locale = useLocale();
    const recentlyViewed = data.recentlyViewed.map(toCardProduct);
    const favorites = data.lists.find((list) => list.is_default);

    return (
        <AccountPage title={th("hello", { name: data.firstName || "empty" })} barTitle={tn("title")}>
            <div className="rounded-tile border border-divider bg-surface p-4 lg:hidden">
                <AccountIdentity firstName={data.firstName} lastName={data.lastName} phone={data.phone} size="lg" />
            </div>

            <Panel
                title={th("myOrders")}
                action={<PanelLink href={routes.account.orders.generate()}>{t("seeAll")}</PanelLink>}
                bodyClassName="px-2 py-3 lg:px-4"
            >
                <OrderCounters counts={data.counts} />
            </Panel>

            {data.awaiting.length > 0 ? (
                <Panel
                    title={th("awaitingTitle")}
                    icon={<MessageSquareText aria-hidden="true" className="size-5 text-accent-ink" />}
                    action={
                        <PanelLink href={routes.account.reviews.generate()}>
                            {th("awaitingCta", {
                                count: data.awaiting.length,
                                formatted: formatNumber(data.awaiting.length, locale),
                            })}
                        </PanelLink>
                    }
                >
                    <ul className="flex gap-3 overflow-x-auto scrollbar-none">
                        {data.awaiting.slice(0, 10).map((row) => (
                            <li key={`${row.order_number}-${row.product.id}`} className="shrink-0">
                                <ShopLink
                                    href={routes.account.reviews.generate()}
                                    title={row.product.name}
                                    className={cn("block rounded-card", FOCUS_RING)}
                                >
                                    <ItemThumb src={row.product.image_url} alt={row.product.name} size={76} />
                                </ShopLink>
                            </li>
                        ))}
                    </ul>
                </Panel>
            ) : null}

            <div className="rounded-tile border border-divider bg-surface px-3 lg:hidden">
                <AccountNavList variant="list" />
            </div>

            <section aria-labelledby="recent-orders" className="hidden flex-col gap-3 lg:flex">
                <div className="flex items-center gap-2">
                    <h2 id="recent-orders" className="flex-1 text-title font-bold text-foreground">
                        {th("recentOrders")}
                    </h2>
                    {data.recentOrders.length > 0 ? (
                        <PanelLink href={routes.account.orders.generate()}>{t("allOrders")}</PanelLink>
                    ) : null}
                </div>
                {data.recentOrders.length === 0 ? (
                    <div className="rounded-tile border border-divider bg-surface">
                        <EmptyState
                            compact
                            icon={Package}
                            title={th("noOrders")}
                            action={<ButtonLink href={routes.products.generate()}>{t("startShopping")}</ButtonLink>}
                        />
                    </div>
                ) : (
                    data.recentOrders.map((order) => <OrderCard key={order.id} order={order} />)
                )}
            </section>

            {favorites ? (
                <ShopLink
                    href={routes.account.list.generate({ id: favorites.id })}
                    className={cn(
                        "flex items-center gap-3 rounded-tile border border-divider bg-surface p-4 hover:bg-muted max-lg:hidden",
                        FOCUS_RING,
                    )}
                >
                    <span className="grid size-11 place-items-center rounded-full bg-sale/10 text-sale">
                        <Heart aria-hidden="true" className="size-5 fill-current" />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-body font-bold text-foreground">{favorites.name}</span>
                        <span className="block text-body-sm text-muted-foreground">
                            {tw("itemCount", {
                                count: favorites.item_count,
                                formatted: formatNumber(favorites.item_count, locale),
                            })}
                        </span>
                    </span>
                    <ChevronForward className="text-muted-foreground" />
                </ShopLink>
            ) : null}

            {recentlyViewed.length > 0 ? (
                <Panel bodyClassName="p-3 lg:p-4">
                    <ProductRail
                        title={tn("recentlyViewed")}
                        icon={History}
                        href={routes.account.recentlyViewed.generate()}
                        products={recentlyViewed}
                    />
                </Panel>
            ) : null}
        </AccountPage>
    );
}
