"use client";

import type { Locale } from "@raayti/shared/i18n";

import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef } from "#/components/ui/data-grid";
import { DataGridCellDate, DataGridCellEntity, DataGridCellImage } from "#/components/ui/data-grid/cells";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import type { SortState } from "#/components/ui/data-grid/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { ArchiveRestore, CopyPlus, Eye, ExternalLink, FileText, MoreHorizontal, Pencil, Pin, PinOff, Trash2 } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { isLiveAffecting, postPath, postTitle, restoresLive } from "#/lib/posts/post-helpers";
import type { AdminPostSummary } from "#/lib/queries/posts";
import { routes } from "#/lib/routes";
import { PostStatus } from "#/views/posts/shared/post-status";

export interface PostColumnContext {
    locale: Locale;
    /** The shop's main language: titles show in it whatever the interface language. */
    contentLocale: string;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    sortLabels: { asc: string; desc: string; hide: string };
    t: (key: string, values?: Record<string, string | number>) => string;
    /** The member holds `posts.publish`: pin / unpin and trashing a live post show only then (§3.2.1). */
    canPublish: boolean;
    /** A category's name in the main language, `undefined` while the categories load. */
    categoryName: (id: number) => string | undefined;
    /** An author's display name, `undefined` when unknown (the team list is admin-only). */
    authorName: (id: number) => string | undefined;
    /** The post's live address on the shop, or `null` (not published, or no usable storefront origin). */
    storefrontUrl: (row: AdminPostSummary) => string | null;
    /** Opens the storefront preview of the row's draft in a new tab (a fresh link each time). */
    onPreview: (row: AdminPostSummary) => void;
    onDuplicate: (row: AdminPostSummary) => void;
    onPin: (row: AdminPostSummary, pinned: boolean) => void;
    onTrash: (row: AdminPostSummary) => void;
    onRestore: (row: AdminPostSummary) => void;
    onDelete: (row: AdminPostSummary) => void;
}

/** The category names a row shows: the primary category first, then the rest in their order. */
export function categoryLabels(row: AdminPostSummary, categoryName: (id: number) => string | undefined): string[] {
    const ids = [...row.category_ids];
    const primary = row.primary_category_id;
    if (primary !== null && ids.includes(primary)) ids.sort((a, b) => Number(b === primary) - Number(a === primary));
    return ids.map(categoryName).filter((name): name is string => name !== undefined && name !== "");
}

/**
 * The Posts list columns (blog spec §5.2): the selection checkbox, the cover thumbnail with the
 * title over its `/blog/…` address, the display status (scheduled time, unpublished-changes dot),
 * the categories (the first, then «+n»), the author, when it was first published and last updated,
 * and the row menu. Rows are one fixed height. There is no order column: the pin order is set by
 * dragging in the pinned tab.
 */
export function buildPostColumns(ctx: PostColumnContext): ColumnDef<AdminPostSummary>[] {
    const { locale, t } = ctx;
    const title = (row: AdminPostSummary) => postTitle(row.title, ctx.contentLocale, t("untitled"));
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
                    aria-label={t("bulk.selectRow", { title: title(row.original) })}
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(value === true)}
                    onClick={(event) => event.stopPropagation()}
                    data-testid="post-row-select"
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 44,
        },
        {
            id: "title",
            header: sortableHeader("title", t("table.title")),
            /** The cover over the title and its address. */
            meta: { lines: 2 },
            size: 380,
            enableHiding: false,
            cell: ({ row }) => (
                <DataGridCellEntity
                    media={<DataGridCellImage src={row.original.cover_url} size={8} fit="cover" icon={FileText} />}
                    name={title(row.original)}
                    href={routes.posts.detail.generate({ id: row.original.id })}
                    secondary={<bdi dir="ltr">{postPath(row.original.slug)}</bdi>}
                />
            ),
        },
        {
            id: "status",
            header: t("table.status"),
            size: 200,
            cell: ({ row }) => (
                <PostStatus
                    status={row.original.display_status}
                    unpublished={row.original.has_unpublished_changes}
                    scheduledAt={row.original.scheduled_publish_at}
                />
            ),
        },
        {
            id: "categories",
            header: t("table.categories"),
            size: 200,
            cell: ({ row }) => {
                const names = categoryLabels(row.original, ctx.categoryName);
                if (names.length === 0) return null;
                return (
                    <span className="flex min-w-0 items-center gap-1.5" title={names.join("، ")}>
                        <span className="truncate">
                            <bdi>{names[0]}</bdi>
                        </span>
                        {names.length > 1 ? (
                            <span className="shrink-0 text-muted-foreground text-meta">
                                {t("table.moreCategories", { count: names.length - 1 })}
                            </span>
                        ) : null}
                    </span>
                );
            },
        },
        {
            id: "author",
            header: t("table.author"),
            size: 160,
            cell: ({ row }) => {
                const id = row.original.author_user_id;
                const name = id === null ? undefined : ctx.authorName(id);
                return name === undefined ? null : (
                    <span className="block truncate" title={name}>
                        <bdi>{name}</bdi>
                    </span>
                );
            },
        },
        {
            id: "published",
            header: sortableHeader("published_at", t("table.published")),
            size: 160,
            /** Absolute: when a post went live is a fact to read, not a recency cue. Never published is blank. */
            cell: ({ row }) =>
                row.original.published_at === null ? null : (
                    <DataGridCellDate value={row.original.published_at} locale={locale} relative={false} />
                ),
        },
        {
            id: "updated",
            header: sortableHeader("updated_at", t("table.updated")),
            size: 160,
            cell: ({ row }) => <DataGridCellDate value={row.original.updated_at} locale={locale} />,
        },
        {
            id: "actions",
            header: () => <span className="sr-only">{t("table.actions")}</span>,
            cell: ({ row }) => <RowMenu row={row.original} ctx={ctx} title={title(row.original)} />,
            enableSorting: false,
            enableHiding: false,
            size: 64,
        },
    ];
}

/**
 * The ⋯ menu: edit, view on the shop (a live post), preview the draft, duplicate, pin / unpin and
 * trash, or restore / delete in the trash. Pinning,
 * trashing a live or scheduled post, and restoring one that comes back live need `posts.publish`,
 * so staff never see them (§3.2.1).
 */
function RowMenu({ row, ctx, title }: { row: AdminPostSummary; ctx: PostColumnContext; title: string }) {
    const { t } = ctx;
    const trashed = row.deleted_at !== null;
    const canTrash = ctx.canPublish || !isLiveAffecting(row.display_status);
    const canRestore = ctx.canPublish || !restoresLive(row);
    const liveUrl = trashed ? null : ctx.storefrontUrl(row);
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
                            aria-label={t("table.actionsFor", { title })}
                            onClick={(event) => {
                                event.stopPropagation();
                                props.onClick?.(event);
                            }}
                            data-testid="post-row-menu"
                        >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                        </IconButton>
                    )}
                />
                <DropdownMenuContent align="end" className="w-56">
                    {trashed ? (
                        <>
                            {canRestore ? (
                                <>
                                    <DropdownMenuItem onClick={() => ctx.onRestore(row)} data-testid="post-row-restore">
                                        <ArchiveRestore className="size-3.5" aria-hidden="true" />
                                        {t("actions.restore")}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                </>
                            ) : null}
                            <DropdownMenuItem variant="danger" onClick={() => ctx.onDelete(row)}>
                                <Trash2 className="size-3.5" aria-hidden="true" />
                                {t("actions.deletePermanently")}
                            </DropdownMenuItem>
                        </>
                    ) : (
                        <>
                            <DropdownMenuItem
                                render={(props) => (
                                    <Link
                                        prefetch={false}
                                        {...props}
                                        href={routes.posts.detail.generate({ id: row.id }) as never}
                                        data-testid="post-row-edit"
                                    >
                                        <Pencil className="size-3.5" aria-hidden="true" />
                                        {t("actions.edit")}
                                    </Link>
                                )}
                            />
                            {liveUrl !== null ? (
                                <DropdownMenuItem
                                    render={(props) => (
                                        <a
                                            {...props}
                                            href={liveUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            data-testid="post-row-view"
                                        >
                                            <ExternalLink className="size-3.5" aria-hidden="true" />
                                            {t("actions.viewOnStore")}
                                        </a>
                                    )}
                                />
                            ) : null}
                            <DropdownMenuItem onClick={() => ctx.onPreview(row)} data-testid="post-row-preview">
                                <Eye className="size-3.5" aria-hidden="true" />
                                {t("actions.preview")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => ctx.onDuplicate(row)}>
                                <CopyPlus className="size-3.5" aria-hidden="true" />
                                {t("actions.duplicate")}
                            </DropdownMenuItem>
                            {ctx.canPublish ? (
                                <DropdownMenuItem onClick={() => ctx.onPin(row, !row.pinned)} data-testid="post-row-pin">
                                    {row.pinned ? (
                                        <PinOff className="size-3.5" aria-hidden="true" />
                                    ) : (
                                        <Pin className="size-3.5" aria-hidden="true" />
                                    )}
                                    {row.pinned ? t("actions.unpin") : t("actions.pin")}
                                </DropdownMenuItem>
                            ) : null}
                            {canTrash ? (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        variant="danger"
                                        onClick={() => ctx.onTrash(row)}
                                        data-testid="post-row-trash"
                                    >
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                        {t("actions.trash")}
                                    </DropdownMenuItem>
                                </>
                            ) : null}
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
