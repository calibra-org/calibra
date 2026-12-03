"use client";

import type { Locale } from "@raayti/shared/i18n";
import type { useTranslations } from "next-intl";

import { Eye, Receipt } from "#/icons";

type TFunction = ReturnType<typeof useTranslations>;

import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef, DataTableColumnHeader, type SortState } from "#/components/ui/data-grid";
import {
    DataGridCellCode,
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellEntity,
    DataGridCellId,
    DataGridCellMoney,
    DataGridCellStatus,
    DataGridCellText,
    DataGridCellEmpty,
} from "#/components/ui/data-grid/cells";
import { ProviderLogo, providerName } from "#/components/ui/provider-logo";
import { formatDateTime, formatNumber } from "#/lib/format";
import type { AdminOrder, OrderStatus } from "#/lib/types";

import { formatSlotDay, formatSlotWindow } from "../shared/delivery-slot";
import { orderPaymentPillTone } from "../shared/order-row";
import { RiskFlagsRow } from "../shared/risk-flag-chip";

import { OrderCustomerCell } from "./customer-cell";
import { RowActions } from "./row-actions";

interface ColumnContext {
    locale: Locale;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    onOpenPreview: (row: AdminOrder) => void;
    onOpenDetail: (row: AdminOrder) => void;
    onMarkCompleted: (row: AdminOrder) => void;
    onRequestTrash: (row: AdminOrder) => void;
    isMarkingCompleted: (orderId: number) => boolean;
    t: TFunction;
    statusT: TFunction;
    /** `PaymentStatus` messages, for the payment column's pill. */
    paymentT: TFunction;
    sortLabels: { asc: string; desc: string; hide: string };
}

/**
 * The list payload carries only the gateway's title snapshot (stored in Persian), not its code, so
 * the known seeded titles map back to their `payment.*` key and render in the active locale.
 */
const PAYMENT_TITLE_KEYS: Record<string, string> = {
    "پرداخت در محل": "cod",
    "انتقال بانکی": "bank_transfer",
    زرین‌پال: "zarinpal",
    آی‌دی‌پی: "idpay",
    آیدی‌پی: "idpay",
    نکست‌پی: "nextpay",
    زیبال: "zibal",
    پی‌دات‌آی‌آر: "payir",
    "درگاه آزمایشی": "mock",
};

function paymentTitle(title: string, ctx: Pick<ColumnContext, "locale" | "t">): string {
    if (title.length === 0) return "—";
    const key = ctx.locale === "fa" ? undefined : PAYMENT_TITLE_KEYS[title];
    return key === undefined ? title : ctx.t(`payment.${key}` as never);
}

/**
 * Builds the order table's columns. The first cluster (`select`, `number`, `date`, `status`,
 * `customer`) is the always-visible spine; subsequent columns can be toggled off through the
 * view-options popover and survive across reloads via the DataTable's localStorage layer.
 */
export function buildOrderColumns(ctx: ColumnContext): ColumnDef<AdminOrder>[] {
    const sortableHeader = (columnId: string, title: string, className?: string) => () => (
        <DataTableColumnHeader
            columnId={columnId}
            title={title}
            sort={ctx.sort}
            onSort={ctx.onSort}
            onHide={() => ctx.onHideColumn(columnId)}
            labels={ctx.sortLabels}
            className={className}
        />
    );

    return [
        {
            id: "select",
            meta: { headerClassName: "!px-2", cellClassName: "!px-2" },
            header: ({ table }) => {
                const all = table.getIsAllRowsSelected();
                const some = table.getIsSomeRowsSelected();
                return (
                    <Checkbox
                        checked={all}
                        indeterminate={!all && some}
                        onCheckedChange={(value) => table.toggleAllRowsSelected(value === true)}
                        aria-label={ctx.t("selectAll")}
                    />
                );
            },
            cell: ({ row }) => (
                <Checkbox
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(value === true)}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={ctx.t("selectRow")}
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 44,
        },
        {
            id: "number",
            header: sortableHeader("order_number", ctx.t("columns.number")),
            size: 116,
            /** The identifier (600) is the row link, with a hover-revealed copy. */
            cell: ({ row }) => (
                <DataGridCellId
                    value={row.original.orderNumber}
                    locale={ctx.locale}
                    href={`/orders/${row.original.id}`}
                    copy={{ label: ctx.t("actions.copyNumber"), value: String(row.original.orderNumber) }}
                />
            ),
        },
        {
            id: "date",
            header: sortableHeader("created_at", ctx.t("columns.date")),
            size: 112,
            /** «امروز» over «۱۴:۱۶»; the full date and time on hover. */
            meta: { lines: 2 },
            cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={ctx.locale} withTime />,
        },
        {
            id: "status",
            header: sortableHeader("status", ctx.t("columns.status")),
            size: 144,
            cell: ({ row }) => {
                const order = row.original;
                return (
                    <span className="inline-flex items-center gap-2">
                        <OrderStatusBadge status={order.status} />
                        {order.riskFlags.length > 0 && <RiskFlagsRow flags={order.riskFlags} />}
                    </span>
                );
            },
        },
        {
            id: "delivery",
            header: sortableHeader("delivery_slot_date", ctx.t("columns.delivery")),
            size: 150,
            /** The booked day over its window; blank when the method has no slots (most orders). */
            meta: { lines: 2 },
            cell: ({ row }) => {
                const slot = row.original.deliverySlot;
                if (!slot) return null;
                return (
                    <DataGridCellEntity
                        name={formatSlotDay(slot.date, ctx.locale, "short")}
                        anchor={false}
                        secondary={
                            <bdi dir="ltr" className="tabular-nums">
                                {formatSlotWindow(slot, ctx.locale)}
                            </bdi>
                        }
                    />
                );
            },
        },
        {
            id: "customer",
            header: () => (
                <DataTableColumnHeader
                    columnId="customer"
                    title={ctx.t("columns.customer")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            meta: { lines: 2 },
            size: 188,
            cell: ({ row }) => <OrderCustomerCell order={row.original} />,
        },
        {
            id: "shipTo",
            header: () => (
                <DataTableColumnHeader
                    columnId="shipTo"
                    title={ctx.t("columns.shipTo")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            cell: ({ row }) => {
                const ship = row.original.shippingAddress;
                if (!ship.city) return <DataGridCellEmpty />;
                return <DataGridCellText value={ship.country ? `${ship.city} · ${ship.country}` : ship.city} />;
            },
            size: 160,
            enableSorting: false,
        },
        {
            id: "total",
            header: sortableHeader("grand_total", ctx.t("columns.total")),
            meta: { lines: 2 },
            size: 148,
            /** The amount is the row's key figure (500) over the muted item count. */
            cell: ({ row }) => (
                <DataGridCellMoney
                    value={row.original.grandTotal}
                    locale={ctx.locale}
                    anchor
                    secondary={
                        row.original.itemCount > 0
                            ? ctx.t("itemsCount", { count: formatNumber(row.original.itemCount, ctx.locale) })
                            : undefined
                    }
                />
            ),
        },
        {
            id: "payment",
            header: () => (
                <DataTableColumnHeader
                    columnId="payment"
                    title={ctx.t("columns.payment")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            size: 112,
            /**
             * The dotless attention pill (the status column owns the dot). Cash on delivery reads neutral,
             * as in the prototype: not paid, but nothing to chase yet. The gateway has its own column.
             */
            cell: ({ row }) => {
                const order = row.original;
                const paidTitle =
                    order.paymentStatus === "paid" && order.paidAt !== null
                        ? formatDateTime(order.paidAt, ctx.locale)
                        : undefined;
                return (
                    <span data-testid="payment-status">
                        <DataGridCellStatus
                            tone={orderPaymentPillTone(order.paymentStatus, { hasRiskFlags: order.riskFlags.length > 0 })}
                            dot={false}
                            title={paidTitle}
                        >
                            {ctx.paymentT(`short.${order.paymentStatus}` as never)}
                        </DataGridCellStatus>
                    </span>
                );
            },
        },
        {
            id: "paymentMethod",
            header: () => (
                <DataTableColumnHeader
                    columnId="paymentMethod"
                    title={ctx.t("columns.paymentMethod")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            size: 140,
            /** The gateway's logo and name on one line. */
            cell: ({ row }) => {
                const order = row.original;
                const snapshot = order.paymentMethodTitle[ctx.locale] || order.paymentMethodTitle.fa;
                const title = paymentTitle(snapshot, ctx);
                const code = order.paymentMethodCode ?? PAYMENT_TITLE_KEYS[order.paymentMethodTitle.fa];
                /** A snapshot that is only the gateway's machine code («cod») reads as the provider's name. */
                const gateway = title === "—" || title === code ? (providerName(code, ctx.locale) ?? title) : title;
                if (gateway === "—") return <DataGridCellText value="—" />;
                return (
                    <span className="flex min-w-0 items-center gap-1.5 text-ui">
                        <ProviderLogo code={code} size="xs" name={gateway} />
                        <span className="truncate" title={gateway}>
                            {gateway}
                        </span>
                    </span>
                );
            },
        },
        {
            id: "source",
            header: () => (
                <DataTableColumnHeader
                    columnId="source"
                    title={ctx.t("columns.source")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            size: 120,
            cell: ({ row }) => <DataGridCellText value={ctx.t(`source.${row.original.createdVia}` as never)} />,
            enableSorting: false,
        },
        {
            id: "items",
            header: () => (
                <DataTableColumnHeader
                    columnId="items"
                    title={ctx.t("columns.items")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            size: 90,
            cell: ({ row }) => <DataGridCellCount value={row.original.itemCount} locale={ctx.locale} emphasis={false} />,
            enableSorting: false,
        },
        {
            id: "coupon",
            header: () => (
                <DataTableColumnHeader
                    columnId="coupon"
                    title={ctx.t("columns.coupon")}
                    canSort={false}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    labels={ctx.sortLabels}
                />
            ),
            size: 140,
            cell: ({ row }) => {
                const codes = row.original.couponCodes;
                /** Empty is the norm (most orders use no coupon), so the cell is blank. */
                if (codes.length === 0) return null;
                return (
                    <span className="flex min-w-0 items-center gap-1" title={codes.join("، ")}>
                        <DataGridCellCode value={codes[0]} />
                        {codes.length > 1 ? (
                            <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
                                +{formatNumber(codes.length - 1, ctx.locale)}
                            </span>
                        ) : null}
                    </span>
                );
            },
            enableSorting: false,
        },
        {
            id: "actions",
            meta: { headerClassName: "!px-2", cellClassName: "!px-2" },
            header: () => (
                <span className="sr-only" aria-hidden="true">
                    {ctx.t("columns.actions")}
                </span>
            ),
            cell: ({ row }) => {
                const order = row.original;
                const canMarkCompleted = order.status === "processing";
                return (
                    <div className="flex items-center justify-end gap-1">
                        {canMarkCompleted && (
                            <IconButton
                                variant="ghost"
                                size="xs"
                                className="invisible opacity-0 transition-opacity group-focus-within/row:visible group-focus-within/row:opacity-100 group-hover/row:visible group-hover/row:opacity-100 pointer-coarse:visible pointer-coarse:size-8 pointer-coarse:opacity-100"
                                aria-label={ctx.t("quickComplete")}
                                disabled={ctx.isMarkingCompleted(order.id)}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    ctx.onMarkCompleted(order);
                                }}
                            >
                                <Receipt className="size-3.5" aria-hidden="true" />
                            </IconButton>
                        )}
                        <IconButton
                            variant="ghost"
                            size="xs"
                            className="invisible opacity-0 transition-opacity group-focus-within/row:visible group-focus-within/row:opacity-100 group-hover/row:visible group-hover/row:opacity-100 pointer-coarse:visible pointer-coarse:size-8 pointer-coarse:opacity-100"
                            aria-label={ctx.t("quickPreview")}
                            onClick={(event) => {
                                event.stopPropagation();
                                ctx.onOpenPreview(order);
                            }}
                        >
                            <Eye className="size-3.5" aria-hidden="true" />
                        </IconButton>
                        <RowActions
                            order={order}
                            onOpenPreview={() => ctx.onOpenPreview(order)}
                            onOpenDetail={() => ctx.onOpenDetail(order)}
                            onRequestTrash={() => ctx.onRequestTrash(order)}
                        />
                    </div>
                );
            },
            enableSorting: false,
            enableHiding: false,
            size: 96,
        },
    ];
}

/** Maps an order status to a short Persian label used in the bulk-action confirmations. */
export function _shortStatusLabel(status: OrderStatus, statusT: TFunction): string {
    return statusT(status);
}
