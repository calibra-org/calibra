"use client";

import type { Locale } from "@raayti/shared/i18n";
import { memo } from "react";

import { CustomerContact, CustomerDisplayName } from "#/components/CustomerDisplayName";
import { SampleLabel } from "#/components/samples/sample-label";
import type { StatusTone } from "#/components/StatusBadge";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef } from "#/components/ui/data-grid";
import {
    DataGridCellAvatar,
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellEmpty,
    DataGridCellEntity,
    DataGridCellMoney,
    DataGridCellStatus,
    DataGridCellText,
} from "#/components/ui/data-grid/cells";
import { DataGridCellTags } from "#/components/ui/data-grid/cells/list";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import type { SortState } from "#/components/ui/data-grid/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { ArrowUpRight, MoreHorizontal, ReceiptText, ShieldCheck, ShieldOff, User, UserCheck, UserX } from "#/icons";
import { customerRecordIdentity, formatPhone, phoneHref } from "#/lib/customer-display";
import { formatCountry, formatMoney } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { scopeFilter } from "#/lib/table-view";
import type { AdminCustomer } from "#/lib/types";
import { localDigits } from "#/views/orders/shared/address-parts";

/** The customer's own full name, or `null` (the entity cell then shows the muted «بی‌نام»). */
function customerName(c: Pick<AdminCustomer, "firstName" | "lastName">): string | null {
    const name = [c.firstName?.trim(), c.lastName?.trim()].filter(Boolean).join(" ");
    return name.length > 0 ? name : null;
}

interface CustomerCardProps {
    customer: AdminCustomer;
    locale: Locale;
    guestLabel: string;
    ordersLabel: (count: number) => string;
}

/**
 * Mobile card for one customer: avatar, name + email, then orders count and lifetime spend.
 * Memoised: DataTable re-invokes the card renderer on every commit (resize, selection), and an
 * unchanged customer shouldn't re-run its formatters.
 */
export const CustomerCard = memo(function CustomerCard({ customer: c, locale, guestLabel, ordersLabel }: CustomerCardProps) {
    const identity = customerRecordIdentity(c);
    return (
        <Link
            prefetch={false}
            href={routes.customers.detail.generate({ id: c.id }) as never}
            className="flex min-w-0 items-center gap-3"
        >
            <DataGridCellAvatar name={customerName(c)} size={7} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                        <CustomerDisplayName
                            identity={identity}
                            className="truncate font-medium text-ui [text-align:match-parent]"
                        />
                        <SampleLabel show={c.isSample} />
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-medium text-ui tabular-nums">
                        {formatMoney(c.totalSpent, locale)}
                    </span>
                </div>
                <div className="flex min-w-0 items-center justify-between gap-2 text-muted-foreground text-meta">
                    {c.hasAccount ? (
                        <CustomerContact identity={identity} className="truncate [text-align:match-parent]" />
                    ) : (
                        <span className="truncate">{guestLabel}</span>
                    )}
                    <span className="shrink-0 whitespace-nowrap">{ordersLabel(c.ordersCount)}</span>
                </div>
            </div>
        </Link>
    );
});

interface ColumnContext {
    locale: Locale;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    sortLabels: { asc: string; desc: string; hide: string };
    t: (key: string, values?: Record<string, string | number>) => string;
    statusT: (key: string) => string;
    /** «نمونه», after a sample customer's name. */
    sampleLabel: string;
    onOpenPreview: (row: AdminCustomer) => void;
    onSuspend: (row: AdminCustomer) => void;
    onUnsuspend: (row: AdminCustomer) => void;
    onSendReset: (row: AdminCustomer) => void;
    onSoftDelete: (row: AdminCustomer) => void;
    onRestore: (row: AdminCustomer) => void;
}

export function buildCustomerColumns(ctx: ColumnContext): ColumnDef<AdminCustomer>[] {
    const { locale, t, statusT, onOpenPreview, onSuspend, onUnsuspend, onSendReset, onSoftDelete, onRestore } = ctx;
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
            header: ({ table }) => {
                const all = table.getIsAllPageRowsSelected();
                const some = table.getIsSomePageRowsSelected();
                return (
                    <Checkbox
                        aria-label={t("selectAll")}
                        checked={all}
                        indeterminate={!all && some}
                        onCheckedChange={(value) => table.toggleAllPageRowsSelected(value === true)}
                    />
                );
            },
            cell: ({ row }) => (
                <Checkbox
                    aria-label={t("selectRow")}
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(value === true)}
                    onClick={(event) => event.stopPropagation()}
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 36,
        },
        {
            id: "customer",
            header: sortableHeader("last_name", t("table.customer")),
            /** The name over the contact line. */
            meta: { lines: 2 },
            size: 260,
            minSize: 200,
            cell: ({ row }) => {
                const c = row.original;
                const contact = c.phone ? formatPhone(c.phone, locale) : c.email;
                /** The name never falls back to the phone (CELLS.md kind 3): a nameless customer reads «بی‌نام». */
                return (
                    <DataGridCellEntity
                        media={<DataGridCellAvatar name={customerName(c)} size={7} />}
                        name={customerName(c)}
                        label={c.isSample ? ctx.sampleLabel : undefined}
                        href={routes.customers.detail.generate({ id: c.id })}
                        secondary={
                            contact ? (
                                <bdi dir="ltr" className="tabular-nums [text-align:match-parent]">
                                    {contact}
                                </bdi>
                            ) : undefined
                        }
                    />
                );
            },
        },
        {
            id: "nationalId",
            header: t("table.nationalId"),
            cell: ({ row }) =>
                row.original.nationalId !== null ? (
                    <bdi dir="ltr" className="tabular-nums">
                        {localDigits(row.original.nationalId, locale)}
                    </bdi>
                ) : (
                    <DataGridCellEmpty />
                ),
        },
        {
            id: "phone",
            header: t("table.phone"),
            size: 140,
            cell: ({ row }) =>
                row.original.phone ? (
                    <a href={phoneHref(row.original.phone)} dir="ltr" className="tabular-nums underline-offset-4 hover:underline">
                        {formatPhone(row.original.phone, locale)}
                    </a>
                ) : (
                    <DataGridCellEmpty />
                ),
        },
        {
            id: "country",
            header: t("table.country"),
            cell: ({ row }) => <DataGridCellText value={formatCountry(row.original.countryDefault, locale)} />,
        },
        {
            id: "channel",
            header: t("table.channel"),
            cell: ({ row }) => <DataGridCellText value={row.original.acquisitionChannel} />,
        },
        {
            id: "ordersCount",
            header: t("table.orders"),
            size: 90,
            /** Orders per customer is the column's point (CELLS.md kind 7): 500 above zero, a muted «۰» otherwise, as on the taxonomy grids. */
            cell: ({ row }) => <DataGridCellCount value={row.original.ordersCount} locale={locale} />,
        },
        {
            id: "totalSpent",
            header: t("table.spent"),
            cell: ({ row }) => <DataGridCellMoney value={row.original.totalSpent} locale={locale} />,
        },
        {
            id: "aov",
            header: t("table.aov"),
            cell: ({ row }) => <DataGridCellMoney value={row.original.averageOrderValue} locale={locale} />,
        },
        {
            id: "lastOrder",
            header: t("table.lastOrder"),
            size: 130,
            /** Blank for a customer with no order yet: the orders count already reads «۰». */
            cell: ({ row }) =>
                row.original.lastOrderAt === null ? null : <DataGridCellDate value={row.original.lastOrderAt} locale={locale} />,
        },
        {
            id: "createdAt",
            header: sortableHeader("created_at", t("table.createdAt")),
            cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={locale} />,
        },
        {
            id: "tags",
            header: t("table.tags"),
            cell: ({ row }) => <DataGridCellTags items={row.original.tags} locale={locale} title={t("table.tags")} />,
        },
        {
            id: "status",
            header: t("table.status"),
            size: 110,
            cell: ({ row }) => {
                const status = row.original.status;
                /** One status, one tone (spec §6.7): active is success here exactly as on payments and deals. */
                const tone: StatusTone =
                    row.original.hasAccount === false
                        ? "neutral"
                        : status === "active"
                          ? "success"
                          : status === "suspended"
                            ? "danger"
                            : "neutral";
                return (
                    <DataGridCellStatus tone={tone}>
                        {row.original.hasAccount === false ? t("guest") : statusT(status)}
                    </DataGridCellStatus>
                );
            },
        },
        {
            id: "actions",
            header: () => <span className="sr-only">{t("table.actions")}</span>,
            cell: ({ row }) => {
                const c = row.original;
                return (
                    /** Row actions wait for hover / focus (spec §4.6); touch keeps them visible. */
                    <div className="flex items-center justify-end gap-0.5 opacity-0 transition-opacity duration-150 pointer-coarse:opacity-100 group-focus-within/row:opacity-100 group-hover/row:opacity-100 has-[[data-popup-open]]:opacity-100">
                        <IconButton
                            type="button"
                            size="xs"
                            onClick={() => onOpenPreview(c)}
                            aria-label={t("rowActions.quickPreview")}
                        >
                            <ArrowUpRight aria-hidden="true" />
                        </IconButton>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={(props) => (
                                    <IconButton {...props} type="button" size="xs" aria-label={t("table.actions")}>
                                        <MoreHorizontal aria-hidden="true" />
                                    </IconButton>
                                )}
                            />
                            <DropdownMenuContent align="end" className="w-56">
                                <DropdownMenuItem
                                    render={(props) => (
                                        <Link
                                            prefetch={false}
                                            {...props}
                                            href={routes.customers.detail.generate({ id: c.id }) as never}
                                        >
                                            <User className="me-2 size-4" aria-hidden="true" />
                                            {t("rowActions.viewProfile")}
                                        </Link>
                                    )}
                                />
                                <DropdownMenuItem
                                    render={(props) => (
                                        <Link
                                            prefetch={false}
                                            {...props}
                                            href={
                                                routes.orders.list.generate(undefined, {
                                                    filter: [scopeFilter("customer_id", c.id)],
                                                }) as never
                                            }
                                        >
                                            <ReceiptText className="me-2 size-4" aria-hidden="true" />
                                            {t("rowActions.viewOrders")}
                                        </Link>
                                    )}
                                />
                                {c.hasAccount ? (
                                    <DropdownMenuItem onClick={() => onSendReset(c)}>
                                        <ShieldCheck className="me-2 size-4" aria-hidden="true" />
                                        {t("rowActions.sendPasswordReset")}
                                    </DropdownMenuItem>
                                ) : null}
                                {c.hasAccount && c.status === "active" ? (
                                    <DropdownMenuItem onClick={() => onSuspend(c)}>
                                        <UserX className="me-2 size-4" aria-hidden="true" />
                                        {t("rowActions.suspend")}
                                    </DropdownMenuItem>
                                ) : null}
                                {c.hasAccount && c.status === "suspended" ? (
                                    <DropdownMenuItem onClick={() => onUnsuspend(c)}>
                                        <UserCheck className="me-2 size-4" aria-hidden="true" />
                                        {t("rowActions.activate")}
                                    </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuSeparator />
                                {c.status !== "deleted" ? (
                                    <DropdownMenuItem onClick={() => onSoftDelete(c)} variant="danger">
                                        <ShieldOff className="me-2 size-4" aria-hidden="true" />
                                        {t("rowActions.delete")}
                                    </DropdownMenuItem>
                                ) : (
                                    <DropdownMenuItem onClick={() => onRestore(c)}>{t("rowActions.restore")}</DropdownMenuItem>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                );
            },
            enableSorting: false,
            enableHiding: false,
            size: 72,
        },
    ];
}
