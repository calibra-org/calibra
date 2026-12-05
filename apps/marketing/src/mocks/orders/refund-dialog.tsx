import { formatOrderNumber } from "@raayti/shared/format";
import type { CSSProperties } from "react";

import { buttonClass } from "#/hero/admin-ui";
import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { money, num } from "#/mocks/dashboard-format";
import { order1046, order1046Refund, recentOrders, RIAL_PER_TOMAN } from "#/mocks/demo-shop";
import { IsolatedText } from "#/mocks/isolated-text";

/** The amount's unit as `money()` prints it (a no-break space, then «تومان»), after the figure. */
const UNIT = money(0).slice(num(0).length);

/** Order #1046's grand total, the dialog's «قابل بازگشت» (nothing has been refunded yet). */
const refundable = recentOrders.find((order) => order.number === order1046.number)?.total ?? 0;

/** The gateway's name as the admin prints it in the refund destination. */
const gateway = adminString(`Orders.list.payment.${order1046.gateway}`);

/**
 * Chapter 2's floating card: the admin's refund dialog (`views/orders/detail/refund-dialog.tsx`)
 * for order #۱۰۴۶, trimmed to what the card has room for: the title over «قابل بازگشت», the two
 * lines with their quantity fields, the restock switch, the total box with its destination
 * («از طریق زرین‌پال»), and the footer. The extra-amount and reason fields are left out.
 *
 * At `pick` the French press line goes 0 → 1, restock turns on (the admin turns it on with the
 * first picked line), the amount counts up and the confirm button names it. The count is one
 * element: a registered `<integer>` (`--ord-refund`, thousands of Toman) printed by a `persian`
 * CSS counter, so it ticks with Persian digits and costs no DOM per step (`orders.css`).
 */
export function RefundDialog() {
    const picked = order1046.refund;
    const style = { "--ord-refund-to": order1046Refund / RIAL_PER_TOMAN / 1000 } as CSSProperties;
    return (
        <div data-admin-mock="" className="ord-dialog flex w-[400px] flex-col gap-4 p-5" style={style}>
            <div className="flex flex-col gap-1.5">
                <p className="font-semibold text-foreground-heading text-heading">
                    {adminString("Orders.record.refundDialog.title", { number: formatOrderNumber(order1046.number, "fa") })}
                </p>
                <p className="text-body text-muted-foreground">
                    {adminString("Orders.record.refundDialog.refundable", { amount: money(refundable) })}
                </p>
            </div>

            <div className="flex flex-col gap-2">
                <p className="font-medium text-foreground text-ui">{adminString("Orders.record.refundDialog.lines")}</p>
                <ul className="flex flex-col divide-y divide-border-subtle rounded-md bg-inset px-3">
                    {order1046.lines.map((line) => {
                        const isPicked = line.product.key === picked.product;
                        return (
                            <li key={line.product.key} className="flex items-center gap-3 py-2">
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate text-foreground text-ui">
                                        <IsolatedText text={line.product.name} />
                                    </span>
                                    <span className="ord-unit text-meta text-muted-foreground">
                                        {adminString("Orders.record.refundDialog.unitPrice", {
                                            amount: money(line.product.price),
                                        })}
                                    </span>
                                </span>
                                <span
                                    className={cn(
                                        "grid h-8 w-16 shrink-0 items-center rounded-md border border-input bg-field px-3 text-foreground text-ui tabular-nums",
                                        isPicked && "ord-qty",
                                    )}
                                >
                                    {isPicked ? (
                                        <>
                                            <span className="ord-qty-before col-start-1 row-start-1">{num(0)}</span>
                                            <span className="ord-qty-after col-start-1 row-start-1">{num(picked.quantity)}</span>
                                        </>
                                    ) : (
                                        num(0)
                                    )}
                                </span>
                                <span className="w-10 shrink-0 text-meta text-muted-foreground tabular-nums">
                                    {adminString("Orders.record.refundDialog.of", { count: num(line.quantity) })}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            </div>

            <div className="flex items-center justify-between gap-4">
                <span className="flex flex-col">
                    <span className="font-medium text-foreground text-ui">
                        {adminString("Orders.record.refundDialog.restock")}
                    </span>
                    <span className="text-meta text-muted-foreground">
                        {adminString("Orders.record.refundDialog.restockHint")}
                    </span>
                </span>
                <span className="ord-switch relative h-4 w-7 shrink-0 rounded-full" />
            </div>

            <div className="flex flex-col gap-1 rounded-md bg-inset px-3 py-2.5">
                <span className="flex items-baseline justify-between gap-3">
                    <span className="text-muted-foreground text-ui">{adminString("Orders.record.refundDialog.total")}</span>
                    <span className="grid font-semibold text-body text-foreground">
                        <span className="ord-zero col-start-1 row-start-1">{money(0)}</span>
                        <span className="ord-count col-start-1 row-start-1">{UNIT}</span>
                    </span>
                </span>
                <span className="text-meta text-muted-foreground">
                    {adminString("Orders.record.refundDialog.destinationGateway", { gateway })}
                </span>
            </div>

            <div className="flex justify-end gap-2">
                <span className={buttonClass("ghost", "md")}>{adminString("Orders.record.refundDialog.cancel")}</span>
                <span className={cn(buttonClass("primary", "md"), "ord-submit grid bg-danger-solid text-danger-foreground")}>
                    <span className="ord-submit-idle col-start-1 row-start-1">
                        {adminString("Orders.record.refundDialog.nothing")}
                    </span>
                    <span className="ord-submit-ready col-start-1 row-start-1">
                        {adminString("Orders.record.refundDialog.submit", { amount: money(order1046Refund) })}
                    </span>
                </span>
            </div>
        </div>
    );
}
