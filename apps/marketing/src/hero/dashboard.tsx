import { CalendarDays, ChevronDown, Plus, ReceiptText, RefreshCw, Truck, UserPlus, Wallet } from "#/icons";
import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { compactMillions, num, signedDelta } from "#/mocks/dashboard-format";
import { deltaPercent, kpis, today } from "#/mocks/demo-shop";

import { buttonClass, StatusBadge, Swap } from "./admin-ui";
import { KpiTile } from "./kpi-tile";
import { RecentOrders } from "./recent-orders";
import { RollingNumber } from "./rolling-number";
import { Sparkline } from "./sparkline";
import { StatusDonut } from "./status-donut";
import { RANGE_DAYS, TopProducts } from "./top-products";
import { SalesTrend } from "./trend-chart";

/**
 * The page header (`apps/admin/src/components/PageHeader.tsx` as `dashboard-view.tsx` fills it):
 * «داشبورد» in `text-page`, the subtitle with the demo's today (no year), then Refresh, the window
 * picker and the view's one primary, «افزودن محصول», at the far inline end.
 */
function PageHeader() {
    const date = `${today.weekday} ${num(today.day)} ${today.month}`;
    return (
        <div className="flex min-h-8 flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex min-h-7 items-center">
                    <span className="font-semibold text-foreground-heading text-page">{adminString("Dashboard.title")}</span>
                </div>
                <span className="text-muted-foreground text-ui">{adminString("Dashboard.subtitle", { date })}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <span className={cn(buttonClass("ghost", "icon-sm"), "text-muted-foreground")}>
                    <RefreshCw />
                </span>
                <span className={buttonClass("secondary", "sm")}>
                    <CalendarDays />
                    {adminString("Dashboard.rangeOption", { days: num(RANGE_DAYS) })}
                    <ChevronDown className="size-3.5 text-faint" />
                </span>
                <span className={buttonClass("primary", "sm")}>
                    <Plus />
                    {adminString("Dashboard.addProduct")}
                </span>
            </div>
        </div>
    );
}

/** The four KPI tiles (`apps/admin/src/views/dashboard/kpi-tiles.tsx`), with what S3 and S6 move. */
function KpiRow() {
    const orders = kpis.ordersToday;
    const revenue = kpis.revenueToday;
    const queue = kpis.awaitingShipment;
    const customers = kpis.newCustomers;
    const revenueBefore = compactMillions(revenue.value.before);
    const revenueAfter = compactMillions(revenue.value.after);
    const delta = (value: number, comparison: number) => signedDelta(deltaPercent(value, comparison));
    return (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
            <KpiTile
                label={adminString("Dashboard.kpi.ordersToday")}
                icon={ReceiptText}
                value={<RollingNumber beat="s3" before={num(orders.value.before)} after={num(orders.value.after)} />}
                delta={
                    <Swap
                        beat="s3"
                        before={delta(orders.value.before, orders.comparison)}
                        after={delta(orders.value.after, orders.comparison)}
                    />
                }
                comparison={adminString("Dashboard.kpi.vsYesterday")}
                chart={<Sparkline series={orders.series} />}
            />
            <KpiTile
                label={adminString("Dashboard.kpi.revenueToday")}
                icon={Wallet}
                value={<RollingNumber beat="s3" before={revenueBefore.amount} after={revenueAfter.amount} />}
                unit={revenueBefore.unit}
                delta={
                    <Swap
                        beat="s3"
                        before={delta(revenue.value.before, revenue.comparison)}
                        after={delta(revenue.value.after, revenue.comparison)}
                    />
                }
                comparison={adminString("Dashboard.kpi.vsYesterday")}
                chart={<Sparkline series={revenue.series} />}
            />
            <KpiTile
                label={adminString("Dashboard.kpi.awaitingShipment")}
                icon={Truck}
                value={<RollingNumber beat="s3-s6" before={num(queue.value.before)} after={num(queue.peak)} />}
                context={
                    <StatusBadge tone="warning">
                        {adminString("Dashboard.kpi.overdue", { count: num(queue.overdue) })}
                    </StatusBadge>
                }
                chart={<Sparkline series={queue.series} muted />}
            />
            <KpiTile
                label={adminString("Dashboard.kpi.newCustomers")}
                icon={UserPlus}
                value={num(customers.value.before)}
                delta={delta(customers.value.before, customers.comparison)}
                comparison={adminString("Dashboard.kpi.vsLastWeek")}
                chart={<Sparkline series={customers.series} />}
            />
        </div>
    );
}

/**
 * The dashboard's main view (`apps/admin/src/views/dashboard/dashboard-view.tsx`) inside the shell's
 * `<main>` (`bg-background px-4 py-5`): the page header, the KPI row, then two card rows.
 *
 * The two rows are swapped against the admin (which shows the trend and status mix first): at the
 * frame's fixed 720px the second row is the last one fully in view, and the story's row insert (S2)
 * and row press (S4) happen in «سفارش‌های اخیر», so that card has to sit above the bottom dissolve.
 * The admin's shop-look card between the KPIs and the rows is left out for the same reason.
 */
export function Dashboard() {
    return (
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-background px-4 py-5">
            <div className="flex flex-col gap-4">
                <PageHeader />
                <KpiRow />
                <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4">
                    <RecentOrders />
                    <TopProducts />
                </div>
                <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4">
                    <SalesTrend />
                    <StatusDonut />
                </div>
            </div>
        </div>
    );
}
