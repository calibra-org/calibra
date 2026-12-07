"use client";

import type { Locale } from "@raayti/shared/i18n";

import { notificationIcon } from "#/components/NotificationBell";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef } from "#/components/ui/data-grid";
import { DataGridCellDate } from "#/components/ui/data-grid/cells";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import type { SortState } from "#/components/ui/data-grid/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { ArrowUpRight, Check, Mail, MoreHorizontal, Trash2 } from "#/icons";
import { type AdminNotification, NOTIFICATION_KINDS, type NotificationKind } from "#/lib/queries/notifications";
import { cn } from "#/lib/utils";

/** The filter group a notification type belongs to (any `ai.*` type is AI, even one added later). */
export function kindOf(type: string): NotificationKind | null {
    for (const [kind, types] of Object.entries(NOTIFICATION_KINDS) as [NotificationKind, readonly string[]][]) {
        if (types.includes(type)) return kind;
    }
    return type.startsWith("ai.") ? "ai" : null;
}

export interface NotificationColumnContext {
    locale: Locale;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    sortLabels: { asc: string; desc: string; hide: string };
    t: (key: string, values?: Record<string, string | number>) => string;
    /** Whether the row leads somewhere (a page, a sheet or a download). */
    canOpen: (row: AdminNotification) => boolean;
    onOpen: (row: AdminNotification) => void;
    onToggleRead: (row: AdminNotification) => void;
    onDelete: (row: AdminNotification) => void;
}

/**
 * The notifications table: selection, the notification itself (glyph, title over its detail, an
 * unread dot and weight), its kind, when it arrived, and the row menu. Rows open their target.
 */
export function buildNotificationColumns(ctx: NotificationColumnContext): ColumnDef<AdminNotification>[] {
    const { locale, t } = ctx;
    return [
        {
            id: "select",
            header: ({ table }) => {
                const all = table.getIsAllPageRowsSelected();
                const some = table.getIsSomePageRowsSelected();
                return (
                    <Checkbox
                        aria-label={t("bulk.selectAll")}
                        checked={all}
                        indeterminate={!all && some}
                        onCheckedChange={(value) => table.toggleAllPageRowsSelected(value === true)}
                    />
                );
            },
            cell: ({ row }) => (
                <Checkbox
                    aria-label={t("bulk.selectRow", { title: row.original.title })}
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(value === true)}
                    onClick={(event) => event.stopPropagation()}
                    data-testid="notification-row-select"
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 44,
        },
        {
            id: "notification",
            header: t("table.notification"),
            meta: { lines: 2 },
            size: 520,
            enableHiding: false,
            cell: ({ row }) => <NotificationCell item={row.original} unreadLabel={t("unreadMarker")} />,
        },
        {
            id: "kind",
            header: t("table.kind"),
            size: 150,
            cell: ({ row }) => {
                const kind = kindOf(row.original.type);
                return (
                    <span className="truncate text-muted-foreground">
                        {kind === null ? t("kinds.other") : t(`kinds.${kind}`)}
                    </span>
                );
            },
        },
        {
            id: "created",
            header: () => (
                <DataTableColumnHeader
                    columnId="created_at"
                    title={t("table.created")}
                    sort={ctx.sort}
                    onSort={ctx.onSort}
                    onHide={() => ctx.onHideColumn("created")}
                    labels={ctx.sortLabels}
                />
            ),
            size: 170,
            cell: ({ row }) =>
                row.original.created_at === null ? null : <DataGridCellDate value={row.original.created_at} locale={locale} />,
        },
        {
            id: "actions",
            header: () => <span className="sr-only">{t("table.actions")}</span>,
            cell: ({ row }) => <RowMenu row={row.original} ctx={ctx} />,
            enableSorting: false,
            enableHiding: false,
            size: 64,
        },
    ];
}

/** Glyph, then the title (bold while unread) over its detail; the unread dot sits in the gutter. */
function NotificationCell({ item, unreadLabel }: { item: AdminNotification; unreadLabel: string }) {
    const unread = item.read_at === null;
    return (
        <div className="relative flex min-w-0 items-center gap-3 ps-3">
            {unread ? (
                <span
                    aria-hidden="true"
                    className="absolute start-0 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-unread-dot"
                />
            ) : null}
            <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground [&>svg]:size-3.5"
            >
                {notificationIcon(item.type)}
            </span>
            <span className="flex min-w-0 flex-col">
                <span className={cn("truncate", unread ? "font-semibold" : "font-medium")} title={item.title}>
                    {unread ? <span className="sr-only">{`${unreadLabel}: `}</span> : null}
                    {item.title}
                </span>
                {item.body !== null ? (
                    <span className="truncate text-muted-foreground text-meta" title={item.body}>
                        {item.body}
                    </span>
                ) : null}
            </span>
        </div>
    );
}

/** The ⋯ menu: open, mark read / unread, delete. */
function RowMenu({ row, ctx }: { row: AdminNotification; ctx: NotificationColumnContext }) {
    const { t } = ctx;
    const unread = row.read_at === null;
    return (
        <div className="flex items-center justify-end">
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={(props) => (
                        <IconButton
                            {...props}
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("table.actionsFor", { title: row.title })}
                            onClick={(event) => {
                                event.stopPropagation();
                                props.onClick?.(event);
                            }}
                        >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                        </IconButton>
                    )}
                />
                <DropdownMenuContent align="end" className="w-52">
                    {ctx.canOpen(row) ? (
                        <DropdownMenuItem onClick={() => ctx.onOpen(row)}>
                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                            {t("actions.open")}
                        </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem onClick={() => ctx.onToggleRead(row)}>
                        {unread ? (
                            <Check className="size-3.5" aria-hidden="true" />
                        ) : (
                            <Mail className="size-3.5" aria-hidden="true" />
                        )}
                        {unread ? t("actions.markRead") : t("actions.markUnread")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="danger" onClick={() => ctx.onDelete(row)}>
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        {t("actions.delete")}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
