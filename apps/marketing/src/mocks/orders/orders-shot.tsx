import { type LogoAsset, logoUrl, providerBrands } from "@raayti/shared/provider-logos";

import { buttonClass, OrderStatusBadge, StatusBadge, type StatusTone } from "#/hero/admin-ui";
import { HeroIcon } from "#/hero/hero-icon";
import { cn } from "#/lib/cn";
import { adminString, type AdminStringKey } from "#/mocks/admin-strings";
import { money, num, orderNo, shopTimeLabel } from "#/mocks/dashboard-format";
import { order1046, ordersList, type OrdersListRow, orderTabs, type PaymentState } from "#/mocks/demo-shop";

/** The five everyday tabs (`status-tabs.tsx` `MAIN_TABS`), with chapter 2's counts. */
const TABS: readonly { label: AdminStringKey; count: number }[] = [
    { label: "Orders.list.tabs.all", count: orderTabs.all },
    { label: "OrderStatus.pending", count: orderTabs.pending },
    { label: "OrderStatus.processing", count: orderTabs.processing },
    { label: "OrderStatus.on_hold", count: orderTabs.onHold },
    { label: "OrderStatus.completed", count: orderTabs.completed },
];

const COLUMNS: readonly AdminStringKey[] = [
    "Orders.list.columns.number",
    "Orders.list.columns.date",
    "Orders.list.columns.status",
    "Orders.list.columns.customer",
    "Orders.list.columns.total",
    "Orders.list.columns.payment",
];

/** The grid's payment pill tone (`views/orders/shared/order-row.ts`): money in hand green, owed amber, COD neutral. */
const PAYMENT_TONE: Record<PaymentState, StatusTone> = {
    paid: "success",
    awaiting_payment: "warning",
    awaiting_collection: "neutral",
};

/**
 * The payment cell: the gateway's official logo (`@raayti/shared/provider-logos`, the 16px tile of
 * panel-kit's `ProviderLogo size="xs"`, drawn as one `<img>`), or the wallet glyph for cash on
 * delivery, then the dotless payment pill.
 */
function PaymentCell({ payment }: { payment: OrdersListRow["payment"] }) {
    const asset = payment.method === "cod" ? undefined : (providerBrands[payment.method]?.logo as LogoAsset);
    return (
        <span className="ord-pay flex min-w-0 items-center gap-2">
            {asset === undefined ? (
                <HeroIcon name="wallet" className="size-4 shrink-0 text-muted-foreground" />
            ) : (
                // oxlint-disable-next-line nextjs/no-img-element -- a bundled 16px brand logo inside an inert mock, as panel-kit draws it; next/image adds a loader for no gain
                <img
                    src={logoUrl(asset)}
                    alt=""
                    width={16}
                    height={16}
                    decoding="async"
                    className="size-4 shrink-0 rounded-[4px] bg-card object-contain p-px ring-1 ring-border"
                />
            )}
            <StatusBadge tone={PAYMENT_TONE[payment.state]} dot={false}>
                {adminString(`PaymentStatus.short.${payment.state}`)}
            </StatusBadge>
        </span>
    );
}

/**
 * Chapter 2's shot (PLAN §3.1 row 6, craft §2.6 ۲٫۰): the admin's orders list for «دانه و دم». The
 * page header («سفارش‌ها», ۷۸ orders, export and new order), the five status tabs with their counts
 * (they agree with the dashboard's 14-day mix, `demo-shop.ts`), and the grid's eight newest orders
 * in six columns: number, date, status, customer, total, payment (gateway logo + pill). The refund
 * dialog floats over it (`refund-dialog.tsx`); `orders.css` holds the states and the phone restyle.
 *
 * From 768 to 1023 the list fits the column in four columns (number, status, total, payment) and the
 * dialog narrows over the payment column. Under 768 the same DOM is one card: the title and the first three orders, each on two lines
 * (PLAN §3.3 "Mobile shots": orders grid → 3 stacked rows). Server markup, decorative.
 */
export function OrdersShot() {
    return (
        <div
            data-admin-mock=""
            className="ord relative flex h-full w-[1344px] flex-col bg-card px-8 pt-7 max-lg:w-full max-md:px-4 max-md:pt-4"
        >
            <div className="flex items-start justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                    <p className="font-semibold text-foreground-heading text-page">{adminString("Orders.list.title")}</p>
                    <p className="text-faint text-meta">
                        {adminString("Orders.list.totalOrders", { count: num(orderTabs.all) })}
                    </p>
                </div>
                <div className="flex items-center gap-2 max-md:hidden">
                    <span className={buttonClass("outline", "md")}>
                        <HeroIcon name="download" />
                        {adminString("Orders.list.export")}
                    </span>
                    <span className={buttonClass("primary", "md")}>
                        <HeroIcon name="plus" />
                        {adminString("Orders.list.newOrder")}
                    </span>
                </div>
            </div>

            <div className="mt-4 flex items-center gap-1 border-border-subtle border-b max-md:hidden">
                {TABS.map((tab, index) => (
                    <span
                        key={tab.label}
                        data-count={num(tab.count)}
                        className={cn(
                            "ord-tab relative inline-flex h-9 items-center gap-1.5 px-2.5 font-medium text-ui",
                            index === 0 ? "text-foreground" : "text-muted-foreground",
                        )}
                        data-active={index === 0 ? "" : undefined}
                    >
                        {adminString(tab.label)}
                    </span>
                ))}
                <span className={cn(buttonClass("ghost", "sm"), "ms-1 text-muted-foreground max-lg:hidden")}>
                    {adminString("Orders.list.tabs.more")}
                    <HeroIcon name="chevronDown" className="size-3.5" />
                </span>
            </div>

            <div className="ord-grid mt-4 grid overflow-clip rounded-lg border border-border max-md:mt-3">
                <div className="ord-head col-span-full grid grid-cols-subgrid">
                    {COLUMNS.map((column) => (
                        <span key={column}>{adminString(column)}</span>
                    ))}
                </div>
                {ordersList.map((order) => (
                    <div
                        key={order.number}
                        className="ord-row col-span-full grid grid-cols-subgrid items-center"
                        data-order={order.number === order1046.number ? "refund" : undefined}
                    >
                        <span className="ord-no font-semibold text-foreground tabular-nums">{orderNo(order.number)}</span>
                        <span className="ord-date text-muted-foreground">{shopTimeLabel(order.placed)}</span>
                        <OrderStatusBadge status={order.status} />
                        <span className="ord-customer truncate text-foreground">{order.customer.name}</span>
                        <span className="ord-total font-medium text-foreground">{money(order.total)}</span>
                        <PaymentCell payment={order.payment} />
                    </div>
                ))}
            </div>
        </div>
    );
}
