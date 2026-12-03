"use client";

import type { Locale } from "@raayti/shared/i18n";
import type { ReactNode } from "react";

import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef } from "#/components/ui/data-grid";
import {
    BooleanMark,
    DataGridCellCode,
    DataGridCellDate,
    DataGridCellMeter,
    DataGridCellMoney,
    DataGridCellStatus,
    DataGridCellText,
    DataGridCellType,
} from "#/components/ui/data-grid/cells";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import type { SortState } from "#/components/ui/data-grid/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { ArchiveRestore, CalendarDays, Copy, CopyPlus, MoreHorizontal, Pencil, Power, Trash2, TrendingUp } from "#/icons";
import { formatNumber, formatPercent } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { AdminCoupon } from "#/lib/types";
import {
    COUPON_STATUS_TONE,
    COUPON_TYPE_INDICATOR,
    couponConstraintParts,
    couponRowAccents,
    couponStatus,
} from "#/views/coupons/shared/coupon-row";

interface ColumnContext {
    locale: Locale;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    sortLabels: { asc: string; desc: string; hide: string };
    t: (key: string, values?: Record<string, string | number>) => string;
    onCopyCode: (code: string) => void;
    onDuplicate: (row: AdminCoupon) => void;
    onQuickTest: (row: AdminCoupon) => void;
    onToggleStatus: (row: AdminCoupon) => void;
    onExtendExpiry: (row: AdminCoupon) => void;
    onSoftDelete: (row: AdminCoupon) => void;
    onRestore: (row: AdminCoupon) => void;
}

/**
 * Build the coupon-list column set. Mirrors the customers list columns shape (sortable headers,
 * sticky select + actions, mobile-card-friendly cell content) so DataTable's pinned-column logic
 * picks them up without per-page wiring.
 */
export function buildCouponColumns(ctx: ColumnContext): ColumnDef<AdminCoupon>[] {
    const { locale, t, onCopyCode, onDuplicate, onQuickTest, onToggleStatus, onExtendExpiry, onSoftDelete, onRestore } = ctx;
    const sortableHeader = (columnId: string, title: string) => () => (
        <DataTableColumnHeader
            columnId={columnId}
            title={title}
            sort={ctx.sort}
            onSort={ctx.onSort}
            onHide={() => ctx.onHideColumn(columnId)}
            labels={ctx.sortLabels}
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
            size: 44,
        },
        {
            id: "code",
            header: sortableHeader("code", t("table.code")),
            cell: ({ row }) => (
                <DataGridCellCode
                    value={row.original.code}
                    identity
                    href={routes.coupons.detail.generate({ id: row.original.id })}
                    copy={{ label: t("rowActions.copyCode") }}
                />
            ),
        },
        {
            id: "value",
            header: t("table.value"),
            /** The type circle heads the value over the muted type label; it replaces the type column. */
            meta: { lines: 2 },
            size: 170,
            cell: ({ row }) => <ValueCell coupon={row.original} locale={locale} t={t} />,
        },
        {
            id: "description",
            header: t("table.description"),
            cell: ({ row }) => <DataGridCellText value={row.original.description[locale]} className="text-muted-foreground" />,
        },
        {
            id: "constraints",
            header: t("table.constraints"),
            cell: ({ row }) => <ConstraintsCell coupon={row.original} t={t} locale={locale} />,
        },
        {
            id: "usage",
            header: t("table.usage"),
            /** The count over its meter, or over «بدون سقف». */
            meta: { lines: 2 },
            size: 140,
            cell: ({ row }) => (
                <DataGridCellMeter
                    value={row.original.usageCount}
                    max={row.original.usageLimitGlobal}
                    locale={locale}
                    note={
                        row.original.recentRedemptions7d > 0
                            ? t("table.recent7dShort", { n: formatNumber(row.original.recentRedemptions7d, locale) })
                            : undefined
                    }
                />
            ),
        },
        {
            id: "startsAt",
            header: sortableHeader("starts_at", t("table.startsAt")),
            cell: ({ row }) => <DataGridCellDate value={row.original.startsAt} locale={locale} />,
        },
        {
            id: "expiresAt",
            header: sortableHeader("expires_at", t("table.expiresAt")),
            /** The relative day over the absolute date. */
            meta: { lines: 2 },
            cell: ({ row }) => <ExpiresCell coupon={row.original} locale={locale} t={t} />,
        },
        {
            /** When the coupon was made: the list's default order (newest first). */
            id: "createdAt",
            header: sortableHeader("created_at", t("table.createdAt")),
            size: 140,
            cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={locale} />,
        },
        {
            id: "minimumAmount",
            header: t("table.minimumAmount"),
            cell: ({ row }) => <DataGridCellMoney value={row.original.minimumAmount} locale={locale} />,
        },
        {
            id: "freeShipping",
            header: t("table.freeShipping"),
            cell: ({ row }) => <BooleanMark value={row.original.freeShipping} />,
        },
        {
            id: "individualUse",
            header: t("table.individualUse"),
            cell: ({ row }) => <BooleanMark value={row.original.individualUse} />,
        },
        {
            id: "status",
            header: t("table.status"),
            size: 120,
            cell: ({ row }) => {
                const status = couponStatus(row.original);
                return <DataGridCellStatus tone={COUPON_STATUS_TONE[status]}>{t(`statusBadge.${status}`)}</DataGridCellStatus>;
            },
        },
        {
            id: "actions",
            header: () => <span className="sr-only">{t("table.actions")}</span>,
            cell: ({ row }) => (
                <div className="flex items-center justify-end">
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={(props) => (
                                <IconButton {...props} type="button" variant="ghost" size="sm" aria-label={t("table.actions")}>
                                    <MoreHorizontal className="size-4" aria-hidden="true" />
                                </IconButton>
                            )}
                        />
                        <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuItem
                                render={(props) => (
                                    <Link
                                        prefetch={false}
                                        {...props}
                                        href={routes.coupons.detail.generate({ id: row.original.id }) as never}
                                    >
                                        <Pencil className="size-3.5" aria-hidden="true" />
                                        {t("rowActions.edit")}
                                    </Link>
                                )}
                            />
                            <DropdownMenuItem onClick={() => onDuplicate(row.original)}>
                                <CopyPlus className="size-3.5" aria-hidden="true" />
                                {t("rowActions.duplicate")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => onCopyCode(row.original.code)}>
                                <Copy className="size-3.5" aria-hidden="true" />
                                {t("rowActions.copyCode")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => onQuickTest(row.original)}>
                                <TrendingUp className="size-3.5" aria-hidden="true" />
                                {t("rowActions.quickTest")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {row.original.deletedAt === null ? (
                                <>
                                    <DropdownMenuItem onClick={() => onToggleStatus(row.original)}>
                                        <Power className="size-3.5" aria-hidden="true" />
                                        {row.original.status === "active" ? t("rowActions.disable") : t("rowActions.activate")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => onExtendExpiry(row.original)}>
                                        <CalendarDays className="size-3.5" aria-hidden="true" />
                                        {t("rowActions.extendExpiry")}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onClick={() => onSoftDelete(row.original)} variant="danger">
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                        {t("rowActions.delete")}
                                    </DropdownMenuItem>
                                </>
                            ) : (
                                <DropdownMenuItem onClick={() => onRestore(row.original)}>
                                    <ArchiveRestore className="size-3.5" aria-hidden="true" />
                                    {t("rowActions.restore")}
                                </DropdownMenuItem>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            ),
            enableSorting: false,
            enableHiding: false,
            size: 56,
        },
    ];
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

/**
 * The value cell: the discount type's circle (percent info, free shipping success, the fixed
 * amounts neutral) heading the value at 500 over the muted type label. The tint drops in a row that
 * already shows two accents (an active coupon about to expire).
 */
function ValueCell({ coupon, locale, t }: { coupon: AdminCoupon; locale: Locale; t: Translate }) {
    const accents = couponRowAccents(coupon);
    const label = t(`discountType.${coupon.discountType}`);
    return (
        <DataGridCellType
            indicator={COUPON_TYPE_INDICATOR[coupon.discountType]}
            label={label}
            muted={!accents.typeTinted}
            value={couponValue(coupon, locale, label)}
        />
    );
}

function couponValue(coupon: AdminCoupon, locale: Locale, label: string): ReactNode {
    if (coupon.discountType === "free_shipping") return label;
    if (coupon.discountType === "percent") return formatPercent(coupon.amountPercent ?? 0, locale);
    return <DataGridCellMoney value={coupon.amountMinor ?? 0} locale={locale} anchor />;
}

/** «۲ شرط» muted with a `title` naming them; blank when the coupon has none (empty is the norm). */
function ConstraintsCell({ coupon, locale, t }: { coupon: AdminCoupon; locale: Locale; t: Translate }) {
    const parts = couponConstraintParts(coupon);
    if (parts.length === 0) return null;
    const detail = parts.map((part) => t(`table.${part.key}Chip`, { n: formatNumber(part.n, locale) })).join("، ");
    return (
        <span className="block truncate text-muted-foreground text-ui tabular-nums" title={detail}>
            {t("table.constraintsCount", { n: formatNumber(parts.length, locale) })}
        </span>
    );
}

/**
 * The expiry as a deadline: relative within a week («۵ روز دیگر») over the absolute date, warning
 * at 7 days or less. An expired coupon's pill already says «منقضی», so its date stays quiet.
 */
function ExpiresCell({ coupon, locale, t }: { coupon: AdminCoupon; locale: Locale; t: Translate }) {
    if (coupon.expiresAt === null) return <span className="text-muted-foreground text-ui">{t("neverExpires")}</span>;
    const accents = couponRowAccents(coupon);
    return (
        <DataGridCellDate
            value={coupon.expiresAt}
            locale={locale}
            kind="deadline"
            absoluteBelow
            signalledElsewhere={accents.status === "expired"}
            tone={accents.expiry}
        />
    );
}
