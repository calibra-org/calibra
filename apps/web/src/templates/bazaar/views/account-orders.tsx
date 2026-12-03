import { Package } from "lucide-react";
import { useTranslations } from "next-intl";

import type { AccountOrder } from "#/lib/account-data";
import { ORDER_TABS, type OrderTab, type OrderTabCounts } from "#/lib/account-orders";
import type { PaginationMeta } from "#/lib/data";
import { routes } from "#/lib/routes";

import { OrderCard } from "../account/orders";
import { AccountPage } from "../account/parts";
import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { LinkTabs } from "../ui/link-tabs";
import { Pager } from "../ui/pager";

/** Order history: the four tabs with counts (URL `?tab=`), order cards newest first, pagination. */
export function AccountOrdersView({
    tab,
    page,
    counts,
    orders,
}: {
    tab: OrderTab;
    page: number;
    counts: OrderTabCounts | null;
    orders: { data: AccountOrder[]; meta: PaginationMeta };
}) {
    const t = useTranslations("accountOrders");
    const ta = useTranslations("bazaar.account");
    return (
        <AccountPage title={t("title")}>
            <LinkTabs
                label={t("tabsLabel")}
                active={tab}
                className="max-lg:-mt-4 max-lg:bg-surface"
                tabs={ORDER_TABS.map((key) => ({
                    value: key,
                    label: t(`tabs.${key}`),
                    href: routes.account.orders.generate(undefined, { tab: key }),
                    count: counts ? counts[key] : undefined,
                }))}
            />
            {orders.data.length === 0 ? (
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState
                        icon={Package}
                        title={t(`empty.${tab}`)}
                        action={
                            tab === "current" ? (
                                <ButtonLink href={routes.products.generate()}>{ta("startShopping")}</ButtonLink>
                            ) : undefined
                        }
                    />
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    {orders.data.map((order) => (
                        <OrderCard key={order.id} order={order} />
                    ))}
                </div>
            )}
            <Pager
                page={page}
                lastPage={orders.meta.lastPage}
                hrefFor={(next) => routes.account.orders.generate(undefined, { tab, page: next })}
            />
        </AccountPage>
    );
}
