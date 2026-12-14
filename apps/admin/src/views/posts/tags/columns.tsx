"use client";

import type { Locale } from "@raayti/shared/i18n";

import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef } from "#/components/ui/data-grid";
import { DataGridCellCount, DataGridCellDate } from "#/components/ui/data-grid/cells";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import type { SortState } from "#/components/ui/data-grid/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { GitMerge, MoreHorizontal, Pencil, Trash2 } from "#/icons";
import type { AdminPostTag } from "#/lib/queries/post-taxonomy";

export interface PostTagColumnContext {
    locale: Locale;
    /** The tag's name in the shop's main language. */
    nameOf: (row: AdminPostTag) => string;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    sortLabels: { asc: string; desc: string; hide: string };
    t: (key: string, values?: Record<string, string | number>) => string;
    onEdit: (row: AdminPostTag) => void;
    onMerge: (row: AdminPostTag) => void;
    onDelete: (row: AdminPostTag) => void;
}

/**
 * The post tags list columns (blog spec §5.5): the selection checkbox, the name, the address, how
 * many posts use the tag, when it last changed, and the row menu (edit, «ادغام با…», delete).
 */
export function buildPostTagColumns(ctx: PostTagColumnContext): ColumnDef<AdminPostTag>[] {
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
                    aria-label={t("bulk.selectRow", { name: ctx.nameOf(row.original) })}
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
            id: "name",
            header: sortableHeader("name", t("table.name")),
            size: 260,
            enableHiding: false,
            cell: ({ row }) => (
                <span className="block truncate font-medium" title={ctx.nameOf(row.original)}>
                    <bdi>{ctx.nameOf(row.original)}</bdi>
                </span>
            ),
        },
        {
            id: "slug",
            header: sortableHeader("slug", t("table.slug")),
            size: 220,
            cell: ({ row }) => (
                <bdi dir="ltr" className="block truncate text-muted-foreground" title={row.original.url_path}>
                    {row.original.slug}
                </bdi>
            ),
        },
        {
            id: "post_count",
            header: sortableHeader("post_count", t("table.posts")),
            size: 120,
            meta: { align: "end" },
            cell: ({ row }) => <DataGridCellCount value={row.original.post_count} locale={locale} />,
        },
        {
            id: "updated_at",
            header: sortableHeader("updated_at", t("table.updated")),
            size: 160,
            cell: ({ row }) => <DataGridCellDate value={row.original.updated_at} locale={locale} />,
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

function RowMenu({ row, ctx }: { row: AdminPostTag; ctx: PostTagColumnContext }) {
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
                            aria-label={t("table.actionsFor", { name: ctx.nameOf(row) })}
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
                    <DropdownMenuItem onClick={() => ctx.onEdit(row)}>
                        <Pencil className="size-3.5" aria-hidden="true" />
                        {t("actions.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => ctx.onMerge(row)}>
                        <GitMerge className="size-3.5" aria-hidden="true" />
                        {t("actions.merge")}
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
