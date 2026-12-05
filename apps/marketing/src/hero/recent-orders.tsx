import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { money, num, orderNo, shopTimeLabel } from "#/mocks/dashboard-format";
import { incomingOrder, order1048, type OrderSummary, recentOrders } from "#/mocks/demo-shop";

import { AdminCard, OrderStatusBadge, Swap } from "./admin-ui";
import { HeroIcon } from "./hero-icon";

/** Five rows, as the dashboard's card (`LIMIT = 5`); a row is the table's 44px floor (`stage.css` `.hx-orders-window`). */
const ROWS = 5;

/**
 * The columns of the admin's auto-layout table, fixed for the demo's data so the grid is stable: the
 * number, the customer (the flexible one), when, the status pill, the amount at the inline end.
 */
const COLUMNS = "grid grid-cols-[72px_minmax(0,1fr)_100px_128px_128px]";

/** `TableHead` (`packages/panel-kit/src/table.tsx`): 40px, `text-meta` 500 in `--table-header-foreground` (the admin sets it to `--muted-foreground`); the band and rules are `.hx-th`. */
const HEAD =
    "hx-th flex h-10 items-center whitespace-nowrap px-3 font-medium text-meta text-muted-foreground first:ps-4 last:justify-end last:pe-4";
/** `TableCell`: `text-ui`, `px-3 py-2.5`, inline-end padding on the last cell. */
const CELL = "flex min-w-0 items-center whitespace-nowrap px-3 first:ps-4 last:justify-end last:pe-4";

function OrderRow({ order, arriving = false }: { order: OrderSummary; arriving?: boolean }) {
    return (
        <div
            data-beat={arriving ? "s2-s3" : undefined}
            data-sheet-open={arriving ? "" : undefined}
            className={cn(
                COLUMNS,
                "hx-order h-11 border-border-subtle border-b text-ui transition-colors duration-150 hover:bg-accent hover:duration-0",
                arriving && "hx-arrival cursor-pointer",
            )}
        >
            <span className={cn(CELL, "hx-order-number font-medium text-muted-foreground tabular-nums")}>
                {orderNo(order.number)}
            </span>
            <span className={cn(CELL, "hx-order-customer gap-2")}>
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted font-medium text-micro text-muted-foreground">
                    {[...order.customer.name][0]}
                </span>
                <span className="truncate font-medium text-foreground">{order.customer.name}</span>
            </span>
            <span className={cn(CELL, "hx-order-time text-faint tabular-nums")}>{shopTimeLabel(order.placed)}</span>
            <span className={cn(CELL, "hx-order-status")}>
                {arriving ? (
                    <Swap
                        beat="s5c"
                        before={<OrderStatusBadge status={order1048.status.before} />}
                        after={<OrderStatusBadge status={order1048.status.after} />}
                    />
                ) : (
                    <OrderStatusBadge status={order.status} />
                )}
            </span>
            <span className={cn(CELL, "hx-order-total font-medium text-foreground tabular-nums")}>{money(order.total)}</span>
        </div>
    );
}

/**
 * «سفارش‌های اخیر» (`apps/admin/src/views/dashboard/recent-orders-card.tsx`): the last five orders
 * as a compact table under a ruled header with «مشاهدهٔ همه». The rows sit in a five-row window;
 * #1048 waits above it and at S2 the list slides down one row (`.hx-push`, 44px), revealing it on
 * top with the arrival wash and pushing #1043 out of the card. Its status pill turns «تکمیل‌شده» on
 * the same beat as the sheet's (S5c), as the admin's list refreshes after «ثبت ارسال».
 *
 * Under 768 the same rows restyle to the admin's phone list (PLAN §3.2): no column head, three rows
 * in the window, each stacked on two lines (`stage.css` `.hx-order`), and the push is one stacked row.
 */
export function RecentOrders() {
    return (
        <AdminCard
            className="hx-orders"
            title={adminString("Dashboard.recentOrders.title")}
            subtitle={adminString("Dashboard.recentOrders.subtitle", { count: num(ROWS) })}
            ruled
            action={
                <span className="inline-flex items-center gap-1 font-medium text-link text-ui">
                    {adminString("Dashboard.recentOrders.viewAll")}
                    <HeroIcon name="arrowEnd" className="size-3.5" />
                </span>
            }
        >
            <div className={cn(COLUMNS, "hx-orders-head")}>
                <span className={HEAD}>{adminString("Dashboard.recentOrders.columns.order")}</span>
                <span className={HEAD}>{adminString("Dashboard.recentOrders.columns.customer")}</span>
                <span className={HEAD}>{adminString("Dashboard.recentOrders.columns.time")}</span>
                <span className={HEAD}>{adminString("Dashboard.recentOrders.columns.status")}</span>
                <span className={HEAD}>{adminString("Dashboard.recentOrders.columns.total")}</span>
            </div>
            <div className="hx-orders-window">
                <div data-beat="s2" className="hx-push">
                    <OrderRow order={incomingOrder} arriving />
                    {recentOrders.map((order) => (
                        <OrderRow key={order.number} order={order} />
                    ))}
                </div>
            </div>
        </AdminCard>
    );
}
