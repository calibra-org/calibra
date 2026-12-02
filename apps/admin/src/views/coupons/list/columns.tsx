"use client";

import type { Locale } from "@raayti/shared/i18n";

import { StatusBadge as StatusPill } from "#/components/StatusBadge";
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
import { Progress } from "#/components/ui/progress";
import {
    ArchiveRestore,
    CalendarDays,
    Check,
    Copy,
    CopyPlus,
    MoreHorizontal,
    Pencil,
    Percent,
    Power,
    Trash2,
    TrendingUp,
    X,
} from "#/icons";
import { formatDate, formatMoney, formatNumber, formatPercent, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import type { AdminCoupon } from "#/lib/types";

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
                <Link
                    prefetch={false}
                    href={`/coupons/${row.original.id}` as never}
                    className="font-medium font-mono underline-offset-4 hover:underline"
                >
                    <bdi dir="ltr">{row.original.code}</bdi>
                </Link>
            ),
        },
        {
            id: "type",
            header: sortableHeader("discount_type", t("table.type")),
            size: 130,
            cell: ({ row }) => <DiscountTypeChip type={row.original.discountType} t={t} />,
        },
        {
            id: "value",
            header: sortableHeader("amount_percent", t("table.value")),
            size: 170,
            cell: ({ row }) => {
                if (row.original.discountType === "free_shipping") return <span className="text-muted-foreground">—</span>;
                if (row.original.discountType === "percent") {
                    return (
                        <span className="font-medium tabular-nums">{formatPercent(row.original.amountPercent ?? 0, locale)}</span>
                    );
                }
                const money = formatMoney(row.original.amountMinor ?? 0, locale);
                return (
                    <span className="block truncate font-medium tabular-nums" title={money}>
                        {money}
                    </span>
                );
            },
        },
        {
            id: "description",
            header: t("table.description"),
            cell: ({ row }) => {
                const text = row.original.description[locale];
                if (!text) return <span className="text-muted-foreground">—</span>;
                return (
                    <span className="line-clamp-1 max-w-xs text-muted-foreground text-ui" title={text}>
                        {text}
                    </span>
                );
            },
        },
        {
            id: "constraints",
            header: t("table.constraints"),
            cell: ({ row }) => <ConstraintChips coupon={row.original} t={t} locale={locale} />,
        },
        {
            id: "usage",
            header: sortableHeader("usage", t("table.usage")),
            /** The count over its progress bar. */
            meta: { lines: 2 },
            size: 120,
            cell: ({ row }) => <UsageCell coupon={row.original} locale={locale} t={t} />,
        },
        {
            id: "startsAt",
            header: sortableHeader("starts_at", t("table.startsAt")),
            cell: ({ row }) => (
                <span className="text-muted-foreground text-meta">
                    {row.original.startsAt === null ? "—" : formatDate(row.original.startsAt, locale)}
                </span>
            ),
        },
        {
            id: "expiresAt",
            header: sortableHeader("expires_at", t("table.expiresAt")),
            /** The date over the days left. */
            meta: { lines: 2 },
            cell: ({ row }) => <ExpiresCell expiresAt={row.original.expiresAt} locale={locale} t={t} />,
        },
        {
            id: "minimumAmount",
            header: t("table.minimumAmount"),
            cell: ({ row }) =>
                row.original.minimumAmount === null ? (
                    <span className="text-muted-foreground">—</span>
                ) : (
                    <span className="tabular-nums">{formatMoney(row.original.minimumAmount, locale)}</span>
                ),
        },
        {
            id: "freeShipping",
            header: t("table.freeShipping"),
            cell: ({ row }) =>
                row.original.freeShipping ? (
                    <Check className="size-4 text-success" aria-hidden="true" />
                ) : (
                    <X className="size-4 text-muted-foreground" aria-hidden="true" />
                ),
        },
        {
            id: "individualUse",
            header: t("table.individualUse"),
            cell: ({ row }) =>
                row.original.individualUse ? (
                    <Check className="size-4 text-success" aria-hidden="true" />
                ) : (
                    <X className="size-4 text-muted-foreground" aria-hidden="true" />
                ),
        },
        {
            id: "status",
            header: t("table.status"),
            size: 110,
            cell: ({ row }) => <StatusBadge coupon={row.original} t={t} />,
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
                                    <Link prefetch={false} {...props} href={`/coupons/${row.original.id}` as never}>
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

/** The discount type is a category, not a state: a neutral label (spec §6.7), never a coloured chip. */
function DiscountTypeChip({ type, t }: { type: AdminCoupon["discountType"]; t: (key: string) => string }) {
    return (
        <Badge>
            {type === "percent" && <Percent aria-hidden="true" />}
            {t(`discountType.${type}`)}
        </Badge>
    );
}

function ConstraintChips({
    coupon,
    locale,
    t,
}: {
    coupon: AdminCoupon;
    locale: Locale;
    t: (key: string, values?: Record<string, string | number>) => string;
}) {
    const chips: string[] = [];
    if (coupon.productConstraintsCount > 0)
        chips.push(t("table.productChip", { n: formatNumber(coupon.productConstraintsCount, locale) }));
    if (coupon.categoryConstraintsCount > 0)
        chips.push(t("table.categoryChip", { n: formatNumber(coupon.categoryConstraintsCount, locale) }));
    if (coupon.brandConstraintsCount > 0)
        chips.push(t("table.brandChip", { n: formatNumber(coupon.brandConstraintsCount, locale) }));
    if (coupon.emailRestrictionsCount > 0)
        chips.push(t("table.emailChip", { n: formatNumber(coupon.emailRestrictionsCount, locale) }));
    if (chips.length === 0) return <span className="text-muted-foreground">—</span>;
    return (
        <div className="flex flex-wrap gap-1">
            {chips.map((chip) => (
                <Badge key={chip}>{chip}</Badge>
            ))}
        </div>
    );
}

function UsageCell({
    coupon,
    locale,
    t,
}: {
    coupon: AdminCoupon;
    locale: Locale;
    t: (key: string, values?: Record<string, string | number>) => string;
}) {
    const used = coupon.usageCount;
    const limit = coupon.usageLimitGlobal;
    const percent = limit !== null && limit > 0 ? Math.min(100, (used / limit) * 100) : null;
    return (
        <div className="flex min-w-[7rem] flex-col gap-1">
            <div className="flex items-center justify-start gap-1 text-meta tabular-nums">
                <span className="font-medium">{formatNumber(used, locale)}</span>
                <span className="text-muted-foreground">/&nbsp;{limit === null ? "∞" : formatNumber(limit, locale)}</span>
                {coupon.recentRedemptions7d > 0 ? (
                    <span className="truncate text-muted-foreground">
                        · {t("table.recent7d", { n: formatNumber(coupon.recentRedemptions7d, locale) })}
                    </span>
                ) : null}
            </div>
            {percent !== null ? <Progress value={percent} className="h-1" /> : null}
        </div>
    );
}

function ExpiresCell({
    expiresAt,
    locale,
    t,
}: {
    expiresAt: string | null;
    locale: Locale;
    t: (key: string, values?: Record<string, string | number>) => string;
}) {
    if (expiresAt === null) return <span className="text-muted-foreground text-meta">{t("neverExpires")}</span>;
    const now = Date.now();
    const expires = new Date(expiresAt).getTime();
    const diffDays = Math.ceil((expires - now) / 86_400_000);
    if (diffDays < 0) {
        return (
            <Badge variant="secondary" tone="danger">
                {t("expiredBadge")}
            </Badge>
        );
    }
    return (
        <div className="flex flex-col">
            <span className="text-meta">{formatDate(expiresAt, locale)}</span>
            {diffDays <= 30 && (
                <span className="text-muted-foreground text-meta">
                    {t("daysToExpiry", { n: formatNumber(diffDays, locale) })}
                </span>
            )}
        </div>
    );
}

/** The coupon's state as the shared status pill (spec §6.7): a 6px dot carries the tone, the word the meaning. */
function StatusBadge({ coupon, t }: { coupon: AdminCoupon; t: (key: string) => string }) {
    if (coupon.deletedAt !== null) return <StatusPill tone="neutral">{t("statusBadge.trashed")}</StatusPill>;
    if (coupon.expiresAt !== null && new Date(coupon.expiresAt).getTime() < Date.now())
        return <StatusPill tone="danger">{t("statusBadge.expired")}</StatusPill>;
    if (coupon.status === "disabled") return <StatusPill tone="neutral">{t("statusBadge.disabled")}</StatusPill>;
    if (coupon.startsAt !== null && new Date(coupon.startsAt).getTime() > Date.now())
        return <StatusPill tone="info">{t("statusBadge.scheduled")}</StatusPill>;
    return <StatusPill tone="success">{t("statusBadge.active")}</StatusPill>;
}

export { formatRelativeTime };
