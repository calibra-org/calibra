"use client";

import type { Locale } from "@raayti/shared/i18n";

import { StatusBadge } from "#/components/StatusBadge";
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
import {
    CheckCircle2,
    CornerDownRight,
    MoreHorizontal,
    ShieldAlert,
    Store,
    ThumbsDown,
    ThumbsUp,
    Trash2,
    XCircle,
} from "#/icons";
import { formatNumber } from "#/lib/format";
import { type AdminPostComment, type AdminPostCommentStatus, COMMENT_STATUS_TONE } from "#/lib/posts/comments";

export interface PostCommentColumnContext {
    locale: Locale;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    sortLabels: { asc: string; desc: string; hide: string };
    t: (key: string, values?: Record<string, string | number>) => string;
    statusLabel: (status: AdminPostCommentStatus) => string;
    onModerate: (row: AdminPostComment, status: AdminPostCommentStatus) => void;
    onReply: (row: AdminPostComment) => void;
    onDelete: (row: AdminPostComment) => void;
}

/**
 * The comments queue columns: the selection checkbox, the comment (author over a one-line excerpt,
 * a reply marked with its arrow and a shop reply with the shop glyph), its post, the status, the
 * likes / dislikes, when it was written, and the row menu (moderate, reply, delete). The full text
 * and the thread live in the `posts.comment` sheet.
 */
export function buildPostCommentColumns(ctx: PostCommentColumnContext): ColumnDef<AdminPostComment>[] {
    const { t, locale } = ctx;
    const sortableHeader = (columnId: string, label: string) => () => (
        <DataTableColumnHeader
            columnId={columnId}
            title={label}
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
                        aria-label={t("bulk.selectAll")}
                        checked={all}
                        indeterminate={!all && some}
                        onCheckedChange={(value) => table.toggleAllPageRowsSelected(value === true)}
                    />
                );
            },
            cell: ({ row }) => (
                <Checkbox
                    aria-label={t("bulk.selectRow", { name: row.original.author_name })}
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
            id: "comment",
            header: () => <span>{t("table.comment")}</span>,
            size: 420,
            enableHiding: false,
            meta: { lines: 2 },
            cell: ({ row }) => {
                const comment = row.original;
                return (
                    <div className="flex min-w-0 flex-col">
                        <span className="flex min-w-0 items-center gap-1.5 font-medium">
                            {comment.parent_id === null ? null : (
                                <CornerDownRight
                                    className="size-3.5 shrink-0 text-muted-foreground"
                                    aria-label={t("table.reply")}
                                    data-rtl-flip
                                />
                            )}
                            {comment.is_shop_reply ? (
                                <Store className="size-3.5 shrink-0 text-link" aria-label={t("table.shopReply")} />
                            ) : null}
                            <bdi className="truncate">{comment.author_name}</bdi>
                        </span>
                        <span dir="auto" className="truncate text-start text-meta text-muted-foreground" title={comment.body}>
                            {comment.body}
                        </span>
                    </div>
                );
            },
        },
        {
            id: "post",
            header: () => <span>{t("table.post")}</span>,
            size: 220,
            cell: ({ row }) => (
                <span className="block truncate text-muted-foreground" title={row.original.post?.title}>
                    <bdi>{row.original.post?.title ?? t("table.postGone")}</bdi>
                </span>
            ),
        },
        {
            id: "status",
            header: () => <span>{t("table.status")}</span>,
            size: 130,
            cell: ({ row }) => (
                <StatusBadge tone={COMMENT_STATUS_TONE[row.original.status]}>{ctx.statusLabel(row.original.status)}</StatusBadge>
            ),
        },
        {
            id: "likes_count",
            header: sortableHeader("likes_count", t("table.votes")),
            size: 120,
            meta: { align: "end" },
            cell: ({ row }) => (
                <span className="inline-flex items-center gap-2.5 text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1" title={t("table.likes")}>
                        <ThumbsUp className="size-3.5" aria-hidden="true" />
                        {formatNumber(row.original.likes_count, locale)}
                    </span>
                    <span className="inline-flex items-center gap-1" title={t("table.dislikes")}>
                        <ThumbsDown className="size-3.5" aria-hidden="true" />
                        {formatNumber(row.original.dislikes_count, locale)}
                    </span>
                </span>
            ),
        },
        {
            id: "created_at",
            header: sortableHeader("created_at", t("table.created")),
            size: 150,
            cell: ({ row }) => <DataGridCellDate value={row.original.created_at} locale={locale} />,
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

function RowMenu({ row, ctx }: { row: AdminPostComment; ctx: PostCommentColumnContext }) {
    const { t } = ctx;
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
                            aria-label={t("table.actionsFor", { name: row.author_name })}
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
                    {row.status === "approved" ? null : (
                        <DropdownMenuItem onClick={() => ctx.onModerate(row, "approved")}>
                            <CheckCircle2 className="size-3.5" aria-hidden="true" />
                            {t("actions.approve")}
                        </DropdownMenuItem>
                    )}
                    {row.status === "rejected" ? null : (
                        <DropdownMenuItem onClick={() => ctx.onModerate(row, "rejected")}>
                            <XCircle className="size-3.5" aria-hidden="true" />
                            {t("actions.reject")}
                        </DropdownMenuItem>
                    )}
                    {row.status === "spam" ? null : (
                        <DropdownMenuItem onClick={() => ctx.onModerate(row, "spam")}>
                            <ShieldAlert className="size-3.5" aria-hidden="true" />
                            {t("actions.spam")}
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => ctx.onReply(row)}>
                        <CornerDownRight className="size-3.5" aria-hidden="true" data-rtl-flip />
                        {t("actions.reply")}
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
