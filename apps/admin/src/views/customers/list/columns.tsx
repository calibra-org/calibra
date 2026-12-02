"use client";

import type { Locale } from "@raayti/shared/i18n";
import { ArrowUpRight, MoreHorizontal, ShieldCheck, ShieldOff, UserCheck, UserX } from "lucide-react";
import { memo } from "react";

import { CustomerContact, CustomerDisplayName } from "#/components/CustomerDisplayName";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Badge } from "#/components/ui/badge";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef } from "#/components/ui/data-grid";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import type { SortState } from "#/components/ui/data-grid/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { ReceiptText, User } from "#/icons";
import { customerRecordIdentity, formatPhone, phoneHref } from "#/lib/customer-display";
import { formatCountry, formatDate, formatMoney, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import type { AdminCustomer } from "#/lib/types";
import { localDigits } from "#/views/orders/shared/address-parts";

/** Initials chip — avatar replacement until we wire real avatars from the user table. */
/** A neutral 28px monogram; a nameless customer gets a person glyph instead of a "?". */
function Initials({ first, last }: { first: string; last: string }) {
    const value = `${first?.[0] ?? ""}${last?.[0] ?? ""}`.toUpperCase();
    return (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted font-medium text-micro text-muted-foreground">
            {value.length > 0 ? value : <User className="size-3.5" aria-hidden="true" />}
        </span>
    );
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
        <Link prefetch={false} href={`/customers/${c.id}` as never} className="flex min-w-0 items-center gap-3">
            <Initials first={c.firstName} last={c.lastName} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                    <CustomerDisplayName identity={identity} className="truncate font-medium text-ui [text-align:match-parent]" />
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
                return (
                    <div className="flex min-w-0 items-center gap-3">
                        <Initials first={c.firstName} last={c.lastName} />
                        <div className="flex min-w-0 flex-col">
                            {/** `dir="auto"` + `text-align: match-parent` keep a Latin name or email truncating at its end, not its start. */}
                            <Link
                                prefetch={false}
                                href={`/customers/${c.id}` as never}
                                className="block truncate font-medium hover:underline [text-align:match-parent]"
                            >
                                <CustomerDisplayName identity={customerRecordIdentity(c)} />
                            </Link>
                            {c.hasAccount ? (
                                <CustomerContact
                                    identity={customerRecordIdentity(c)}
                                    className="block truncate text-muted-foreground text-meta [text-align:match-parent]"
                                />
                            ) : (
                                <span className="truncate text-muted-foreground text-meta">{t("guest")}</span>
                            )}
                        </div>
                    </div>
                );
            },
        },
        {
            id: "nationalId",
            header: t("table.nationalId"),
            cell: ({ row }) =>
                row.original.nationalId !== null ? (
                    <bdi dir="ltr" className="text-meta tabular-nums">
                        {localDigits(row.original.nationalId, locale)}
                    </bdi>
                ) : (
                    <span className="text-muted-foreground">—</span>
                ),
        },
        {
            id: "phone",
            header: t("table.phone"),
            size: 140,
            cell: ({ row }) =>
                row.original.phone ? (
                    <a href={phoneHref(row.original.phone)} dir="ltr" className="text-meta tabular-nums hover:underline">
                        {formatPhone(row.original.phone, locale)}
                    </a>
                ) : (
                    <span className="text-muted-foreground">—</span>
                ),
        },
        {
            id: "country",
            header: t("table.country"),
            cell: ({ row }) => <span className="text-meta">{formatCountry(row.original.countryDefault, locale) ?? "—"}</span>,
        },
        {
            id: "channel",
            header: t("table.channel"),
            cell: ({ row }) => <span className="text-meta">{row.original.acquisitionChannel ?? "—"}</span>,
        },
        {
            id: "ordersCount",
            header: t("table.orders"),
            size: 90,
            cell: ({ row }) => <span className="tabular-nums">{formatNumber(row.original.ordersCount, locale)}</span>,
        },
        {
            id: "totalSpent",
            header: t("table.spent"),
            cell: ({ row }) => <span className="tabular-nums">{formatMoney(row.original.totalSpent, locale)}</span>,
        },
        {
            id: "aov",
            header: t("table.aov"),
            cell: ({ row }) => formatMoney(row.original.averageOrderValue, locale),
        },
        {
            id: "lastOrder",
            header: t("table.lastOrder"),
            size: 130,
            cell: ({ row }) =>
                row.original.lastOrderAt !== null ? (
                    <span title={formatDate(row.original.lastOrderAt, locale)} className="text-muted-foreground text-meta">
                        {formatRelativeTime(row.original.lastOrderAt, locale)}
                    </span>
                ) : (
                    <span className="text-muted-foreground">—</span>
                ),
        },
        {
            id: "createdAt",
            header: sortableHeader("created_at", t("table.createdAt")),
            cell: ({ row }) => (
                <span title={formatDate(row.original.createdAt, locale)} className="text-muted-foreground text-meta">
                    {formatRelativeTime(row.original.createdAt, locale)}
                </span>
            ),
        },
        {
            id: "tags",
            header: t("table.tags"),
            cell: ({ row }) => {
                const visible = row.original.tags.slice(0, 3);
                const overflow = Math.max(0, row.original.tags.length - 3);
                if (visible.length === 0) return <span className="text-muted-foreground">—</span>;
                return (
                    <div className="flex flex-wrap gap-1">
                        {visible.map((tag) => (
                            <Badge key={tag}>{tag}</Badge>
                        ))}
                        {overflow > 0 && <Badge>+{formatNumber(overflow, locale)}</Badge>}
                    </div>
                );
            },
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
                return <StatusBadge tone={tone}>{row.original.hasAccount === false ? t("guest") : statusT(status)}</StatusBadge>;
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
                                        <Link prefetch={false} {...props} href={`/customers/${c.id}` as never}>
                                            <User className="me-2 size-4" aria-hidden="true" />
                                            {t("rowActions.viewProfile")}
                                        </Link>
                                    )}
                                />
                                <DropdownMenuItem
                                    render={(props) => (
                                        <Link prefetch={false} {...props} href={`/orders?customer_id=${c.id}` as never}>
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
                                    <DropdownMenuItem onClick={() => onSoftDelete(c)} className="text-danger">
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
