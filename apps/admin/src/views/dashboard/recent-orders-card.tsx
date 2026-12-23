"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { SampleLabel } from "#/components/samples/sample-label";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { ArrowEnd } from "#/icons";
import { formatDate, formatMoney, formatOrderNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { useRecentOrders } from "#/lib/queries/dashboard";
import { routes } from "#/lib/routes";
import { isRowControlClick } from "#/lib/row-click";
import type { AdminOrder } from "#/lib/types";

import { DashboardCard, WidgetEmpty, WidgetError } from "./dashboard-card";
import { initialOf, relativeShopDay, SHOP_TZ, shopTime } from "./dashboard-lib";

const LIMIT = 5;

/**
 * «سفارش‌های اخیر»: the shop's last five orders as a compact table — number, customer with an
 * initial avatar, when (today / yesterday / a date, in shop time), the soft status pill and the
 * amount at the inline end — with «مشاهدهٔ همه» to the orders list. A click anywhere on a row opens
 * the order, as in the orders list; the number is the link for the keyboard and new tabs. Five skeleton rows while it
 * loads, so the card is the same height loading and loaded.
 */
export function RecentOrdersCard({ now }: { now: Date }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard.recentOrders");
    const orders = useRecentOrders(LIMIT);
    const rows = orders.data ?? [];

    return (
        <DashboardCard
            title={t("title")}
            subtitle={t("subtitle", { count: new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(LIMIT) })}
            ruled
            data-testid="dashboard-recent-orders"
            action={
                <Link
                    href={routes.orders.list.generate()}
                    className="inline-flex items-center gap-1 font-medium text-link text-ui hover:underline"
                >
                    {t("viewAll")}
                    <ArrowEnd className="size-3.5" aria-hidden="true" />
                </Link>
            }
        >
            {orders.isError ? (
                <WidgetError onRetry={() => void orders.refetch()} className="h-[236px]" />
            ) : !orders.isPending && rows.length === 0 ? (
                <WidgetEmpty className="h-[236px]" illustration="orders">
                    {t("empty")}
                </WidgetEmpty>
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t("columns.order")}</TableHead>
                            <TableHead>{t("columns.customer")}</TableHead>
                            <TableHead className="max-sm:hidden">{t("columns.time")}</TableHead>
                            <TableHead>{t("columns.status")}</TableHead>
                            <TableHead className="text-end">{t("columns.total")}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {orders.isPending
                            ? Array.from({ length: LIMIT }, (_, i) => <SkeletonRow key={`skeleton-${String(i)}`} />)
                            : rows.map((order) => <OrderRow key={order.id} order={order} locale={locale} now={now} />)}
                    </TableBody>
                </Table>
            )}
        </DashboardCard>
    );
}

function OrderRow({ order, locale, now }: { order: AdminOrder; locale: Locale; now: Date }) {
    const t = useTranslations("Dashboard.recentOrders");
    const router = useRouter();
    const href = routes.orders.detail.generate({ id: order.id }) as never;
    const name = order.customerName || t("guest");
    const created = new Date(order.createdAt);
    const day = relativeShopDay(created, now);
    const time = shopTime(created, locale);
    const when =
        day === "earlier"
            ? t("dated", {
                  date: formatDate(order.createdAt, locale, { day: "numeric", month: "short", timeZone: SHOP_TZ }),
                  time,
              })
            : t(day, { time });
    return (
        <TableRow
            className="cursor-pointer"
            onClick={(event) => {
                if (!isRowControlClick(event.target)) router.push(href);
            }}
        >
            <TableCell className="font-medium text-muted-foreground tabular-nums">
                <Link href={href} className="hover:text-foreground hover:underline">
                    #{formatOrderNumber(order.orderNumber, locale)}
                </Link>
            </TableCell>
            <TableCell className="max-w-48">
                <span className="flex min-w-0 items-center gap-2">
                    <span
                        aria-hidden="true"
                        className="grid size-6 shrink-0 place-items-center rounded-full bg-muted font-medium text-micro text-muted-foreground"
                    >
                        {initialOf(name)}
                    </span>
                    <span className="truncate font-medium text-foreground" title={name}>
                        {name}
                    </span>
                    <SampleLabel show={order.isSample} />
                </span>
            </TableCell>
            <TableCell className="text-faint tabular-nums max-sm:hidden" suppressHydrationWarning>
                {when}
            </TableCell>
            <TableCell>
                <OrderStatusBadge status={order.status} />
            </TableCell>
            <TableCell className="text-end font-medium text-foreground tabular-nums">
                {formatMoney(order.grandTotal, locale)}
            </TableCell>
        </TableRow>
    );
}

function SkeletonRow() {
    return (
        <TableRow className="hover:bg-transparent">
            <TableCell>
                <Skeleton className="h-3.5 w-12" />
            </TableCell>
            <TableCell>
                <span className="flex items-center gap-2">
                    <Skeleton className="size-6 rounded-full" />
                    <Skeleton className="h-3.5 w-24" />
                </span>
            </TableCell>
            <TableCell className="max-sm:hidden">
                <Skeleton className="h-3.5 w-20" />
            </TableCell>
            <TableCell>
                <Skeleton className="h-5 w-16 rounded-full" />
            </TableCell>
            <TableCell>
                <Skeleton className="ms-auto h-3.5 w-24" />
            </TableCell>
        </TableRow>
    );
}
