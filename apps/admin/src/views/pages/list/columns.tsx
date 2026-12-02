"use client";

import type { Locale } from "@raayti/shared/i18n";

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
import { ArchiveRestore, CopyPlus, ExternalLink, MoreHorizontal, Palette, Settings, Trash2 } from "#/icons";
import { formatDate, formatDateTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { pageTitle, readablePagePath } from "#/lib/pages/page-helpers";
import type { AdminPageSummary } from "#/lib/queries/pages";
import { PageStatus } from "#/views/pages/shared/page-status";

export interface PageColumnContext {
    locale: Locale;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    sortLabels: { asc: string; desc: string; hide: string };
    t: (key: string, values?: Record<string, string | number>) => string;
    /** The template can design pages (the Composer actions show only then). */
    composable: boolean;
    /** The shopper URL of a live page, `null` when the storefront origin is unknown. */
    storeUrl: (slug: string) => string | null;
    onEditInComposer: (row: AdminPageSummary) => void;
    onDuplicate: (row: AdminPageSummary) => void;
    onTrash: (row: AdminPageSummary) => void;
    onRestore: (row: AdminPageSummary) => void;
    onDelete: (row: AdminPageSummary) => void;
}

/**
 * The Pages list columns: the selection checkbox (bulk actions; `x` toggles the focused row), the title with its address under it, the display status (plus the
 * unpublished-changes dot), the last update, and the row menu. Rows are one fixed height; the title
 * and address each truncate to one line. There is no order column: pages have no manual order.
 */
export function buildPageColumns(ctx: PageColumnContext): ColumnDef<AdminPageSummary>[] {
    const { locale, t } = ctx;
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
                        aria-label={t("bulk.selectAll")}
                        checked={all}
                        indeterminate={!all && some}
                        onCheckedChange={(value) => table.toggleAllPageRowsSelected(value === true)}
                    />
                );
            },
            cell: ({ row }) => (
                <Checkbox
                    aria-label={t("bulk.selectRow", { title: pageTitle(row.original.title, locale) })}
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(value === true)}
                    onClick={(event) => event.stopPropagation()}
                    data-testid="page-row-select"
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 44,
        },
        {
            id: "title",
            header: t("table.title"),
            /** The title over its address. */
            meta: { lines: 2 },
            size: 360,
            enableHiding: false,
            cell: ({ row }) => {
                const title = pageTitle(row.original.title, locale);
                const path = readablePagePath(row.original.slug);
                return (
                    <div className="flex min-w-0 flex-col">
                        <Link
                            prefetch={false}
                            href={`/pages/${row.original.id}` as never}
                            className="truncate font-medium hover:underline"
                            title={title}
                            onClick={(event) => event.stopPropagation()}
                        >
                            <bdi>{title}</bdi>
                        </Link>
                        <span className="block truncate text-muted-foreground text-meta" title={path}>
                            <bdi dir="ltr">{path}</bdi>
                        </span>
                    </div>
                );
            },
        },
        {
            id: "status",
            header: t("table.status"),
            size: 200,
            cell: ({ row }) => (
                <PageStatus status={row.original.display_status} unpublished={row.original.has_unpublished_changes} />
            ),
        },
        {
            id: "updated",
            header: sortableHeader("updated_at", t("table.updated")),
            size: 160,
            cell: ({ row }) => (
                <span
                    className="truncate text-muted-foreground text-meta"
                    title={formatDateTime(row.original.updated_at, locale)}
                >
                    {formatDate(row.original.updated_at, locale)}
                </span>
            ),
        },
        {
            id: "published",
            header: sortableHeader("published_at", t("table.published")),
            size: 160,
            cell: ({ row }) =>
                row.original.published_at === null ? (
                    <span className="text-muted-foreground">—</span>
                ) : (
                    <span
                        className="truncate text-muted-foreground text-meta"
                        title={formatDateTime(row.original.published_at, locale)}
                    >
                        {formatDate(row.original.published_at, locale)}
                    </span>
                ),
        },
        {
            id: "actions",
            header: () => <span className="sr-only">{t("table.actions")}</span>,
            cell: ({ row }) => <RowMenu row={row.original} ctx={ctx} />,
            enableSorting: false,
            enableHiding: false,
            size: 120,
        },
    ];
}

/** The ⋯ menu: Composer / settings / store / duplicate / trash, or restore / delete in the trash. */
function RowMenu({ row, ctx }: { row: AdminPageSummary; ctx: PageColumnContext }) {
    const { t } = ctx;
    const trashed = row.deleted_at !== null;
    const storeUrl = row.display_status === "published" ? ctx.storeUrl(row.slug) : null;
    const title = pageTitle(row.title, ctx.locale);
    return (
        <div className="flex items-center justify-end gap-0.5">
            {!trashed && ctx.composable ? (
                <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t("actions.editInComposerFor", { title })}
                    onClick={(event) => {
                        event.stopPropagation();
                        ctx.onEditInComposer(row);
                    }}
                    data-testid="page-row-design"
                >
                    <Palette className="size-4" aria-hidden="true" />
                </IconButton>
            ) : null}
            {storeUrl !== null ? (
                <IconButton variant="ghost" size="sm" asChild aria-label={t("actions.viewOnStoreFor", { title })}>
                    <a
                        href={storeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(event) => event.stopPropagation()}
                        data-testid="page-row-view"
                    >
                        <ExternalLink className="size-4" aria-hidden="true" />
                    </a>
                </IconButton>
            ) : null}
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={(props) => (
                        <IconButton
                            {...props}
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("table.actionsFor", { title })}
                            onClick={(event) => {
                                event.stopPropagation();
                                props.onClick?.(event);
                            }}
                        >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                        </IconButton>
                    )}
                />
                <DropdownMenuContent align="end" className="w-56">
                    {trashed ? (
                        <>
                            <DropdownMenuItem onClick={() => ctx.onRestore(row)}>
                                <ArchiveRestore className="size-3.5" aria-hidden="true" />
                                {t("actions.restore")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="danger" onClick={() => ctx.onDelete(row)}>
                                <Trash2 className="size-3.5" aria-hidden="true" />
                                {t("actions.deletePermanently")}
                            </DropdownMenuItem>
                        </>
                    ) : (
                        <>
                            {ctx.composable ? (
                                <DropdownMenuItem onClick={() => ctx.onEditInComposer(row)}>
                                    <Palette className="size-3.5" aria-hidden="true" />
                                    {t("actions.editInComposer")}
                                </DropdownMenuItem>
                            ) : null}
                            <DropdownMenuItem
                                render={(props) => (
                                    <Link prefetch={false} {...props} href={`/pages/${row.id}` as never}>
                                        <Settings className="size-3.5" aria-hidden="true" />
                                        {t("actions.settings")}
                                    </Link>
                                )}
                            />
                            {storeUrl !== null ? (
                                <DropdownMenuItem
                                    render={(props) => (
                                        <a {...props} href={storeUrl} target="_blank" rel="noopener noreferrer">
                                            <ExternalLink className="size-3.5" aria-hidden="true" />
                                            {t("actions.viewOnStore")}
                                        </a>
                                    )}
                                />
                            ) : null}
                            <DropdownMenuItem onClick={() => ctx.onDuplicate(row)}>
                                <CopyPlus className="size-3.5" aria-hidden="true" />
                                {t("actions.duplicate")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="danger" onClick={() => ctx.onTrash(row)}>
                                <Trash2 className="size-3.5" aria-hidden="true" />
                                {t("actions.trash")}
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
