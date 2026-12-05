import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { compactMoney, compactMoneySteps, num, signedDelta } from "#/mocks/dashboard-format";
import { deltaPercent, kpis, today } from "#/mocks/demo-shop";

import { buttonClass, StatusBadge, Swap } from "./admin-ui";
import { DesignCard } from "./design-card";
import { HeroIcon } from "./hero-icon";
import { KpiTile } from "./kpi-tile";
import { RecentOrders } from "./recent-orders";
import { CountingNumber, RollingNumber } from "./rolling-number";
import { SalesRow } from "./sales-row";
import { Sparkline } from "./sparkline";
import { RANGE_DAYS, TopProducts } from "./top-products";

/**
 * The page header (`apps/admin/src/components/PageHeader.tsx` as `dashboard-view.tsx` fills it):
 * «داشبورد» in `text-page`, the subtitle with the demo's today (no year), then Refresh, the window
 * picker and the view's one primary, «افزودن محصول», at the far inline end. Under 768 the phone frame
 * has no room for it (PLAN §3.2): the top bar already names the shop, and the KPIs start right under it.
 */
function PageHeader() {
    const date = `${today.weekday} ${num(today.day)} ${today.month}`;
    return (
        <div className="flex min-h-8 flex-wrap items-start justify-between gap-x-4 gap-y-2 max-md:hidden">
            <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex min-h-7 items-center">
                    <span className="font-semibold text-foreground-heading text-page">{adminString("Dashboard.title")}</span>
                </div>
                <span className="text-muted-foreground text-ui">{adminString("Dashboard.subtitle", { date })}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <span className={cn(buttonClass("ghost", "icon-sm"), "text-muted-foreground")}>
                    <HeroIcon name="refresh" />
                </span>
                <span className={buttonClass("secondary", "sm")}>
                    <HeroIcon name="calendar" />
                    {adminString("Dashboard.rangeOption", { days: num(RANGE_DAYS) })}
                    <HeroIcon name="chevronDown" className="size-3.5 text-faint" />
                </span>
                <span className={buttonClass("primary", "sm")}>
                    <HeroIcon name="plus" />
                    {adminString("Dashboard.addProduct")}
                </span>
            </div>
        </div>
    );
}

/**
 * The four KPI tiles (`apps/admin/src/views/dashboard/kpi-tiles.tsx`), with what S3 and S6 move: one
 * row of four from 768 up, two by two below (PLAN §3.2).
 */
function KpiRow() {
    const orders = kpis.ordersToday;
    const revenue = kpis.revenueToday;
    const queue = kpis.awaitingShipment;
    const customers = kpis.newCustomers;
    const revenueBefore = compactMoney(revenue.value.before);
    const revenueAfter = compactMoney(revenue.value.after);
    const delta = (value: number, comparison: number) => signedDelta(deltaPercent(value, comparison));
    return (
        <div className="hx-kpis grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3 max-md:grid-cols-2 max-md:gap-2">
            <KpiTile
                label={adminString("Dashboard.kpi.ordersToday")}
                icon="receipt"
                value={<RollingNumber beat="s3" before={num(orders.value.before)} after={num(orders.value.after)} />}
                delta={
                    <Swap
                        beat="s3"
                        before={delta(orders.value.before, orders.comparison)}
                        after={delta(orders.value.after, orders.comparison)}
                    />
                }
                chart={<Sparkline series={orders.series} />}
            />
            <KpiTile
                label={adminString("Dashboard.kpi.revenueToday")}
                icon="wallet"
                value={
                    <CountingNumber
                        beat="s3"
                        before={revenueBefore.amount}
                        after={revenueAfter.amount}
                        steps={compactMoneySteps(revenue.value.before, revenue.value.after, 6)}
                    />
                }
                unit={revenueBefore.unit}
                delta={
                    <Swap
                        beat="s3"
                        before={delta(revenue.value.before, revenue.comparison)}
                        after={delta(revenue.value.after, revenue.comparison)}
                    />
                }
                chart={<Sparkline series={revenue.series} />}
            />
            <KpiTile
                label={adminString("Dashboard.kpi.awaitingShipment")}
                icon="truck"
                value={<RollingNumber beat="s3-s6" before={num(queue.value.before)} after={num(queue.peak)} />}
                context={
                    <StatusBadge tone="warning">
                        {adminString("Dashboard.kpi.overdue", { count: num(queue.overdue) })}
                    </StatusBadge>
                }
            />
            <KpiTile
                label={adminString("Dashboard.kpi.newCustomers")}
                icon="userPlus"
                value={num(customers.value.before)}
                delta={delta(customers.value.before, customers.comparison)}
                chart={<Sparkline series={customers.series} />}
            />
        </div>
    );
}

/**
 * The dashboard's main view (`apps/admin/src/views/dashboard/dashboard-view.tsx`) inside the shell's
 * `<main>` (`bg-background px-4 py-5`): the page header, the KPI row, then one card row.
 *
 * The rows follow the admin's order: the shop-look card, the sales trend beside the status mix
 * (`sales-row.tsx`), then «سفارش‌های اخیر» beside the best sellers, where the story's row insert (S2)
 * and row press (S4) happen. The frame is a fixed-height monitor (`--mk-frame-h`): what runs past
 * its foot is clipped, never scrolled.
 *
 * Under 768 the same tree restyles to the phone frame (PLAN §3.2, never `scale()`): no page header,
 * the KPIs two by two, and «سفارش‌های اخیر» alone, its rows stacked (`stage.css`).
 */
export function Dashboard() {
    return (
        <div className="hx-dashboard relative min-h-0 min-w-0 flex-1 overflow-hidden bg-background px-4 py-5 max-md:px-3 max-md:py-3">
            <div className="flex flex-col gap-4 max-md:gap-3">
                <PageHeader />
                <KpiRow />
                <DesignCard />
                <SalesRow />
                <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4 max-md:grid-cols-1">
                    <RecentOrders />
                    <TopProducts className="max-md:hidden" />
                </div>
            </div>
        </div>
    );
}
