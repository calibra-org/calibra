"use client";

import { READINESS_CHECKS } from "@raayti/composer/post";
import type { Locale } from "@raayti/shared/i18n";

import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef } from "#/components/ui/data-grid";
import { DataGridCellDate, DataGridCellEntity, DataGridCellImage } from "#/components/ui/data-grid/cells";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { DataTableColumnHeader } from "#/components/ui/data-grid/data-table-column-header";
import type { SortState } from "#/components/ui/data-grid/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { UserAvatar, type UserAvatarImage } from "#/components/UserAvatar";
import {
    ArchiveRestore,
    Copy,
    CopyPlus,
    Eye,
    ExternalLink,
    FileText,
    MoreHorizontal,
    Pencil,
    Pin,
    PinOff,
    Trash2,
} from "#/icons";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { isLiveAffecting, postPath, postTitle, restoresLive } from "#/lib/posts/post-helpers";
import type { AdminPostSummary } from "#/lib/queries/posts";
import { routes } from "#/lib/routes";
import { PostStatus } from "#/views/posts/shared/post-status";
import { UrlPath } from "#/views/posts/shared/url-path";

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
    /** The post's live address on the shop, or `null` (not published, or no usable storefront origin). */
    storefrontUrl: (row: AdminPostSummary) => string | null;
    /** The post's full address on the shop whether or not it is live yet, or `null` with no storefront origin. */
    addressUrl: (row: AdminPostSummary) => string | null;
    /** The author's photo, when the team list is loaded (admins only); initials otherwise. */
    authorAvatar: (authorId: number) => UserAvatarImage | null | undefined;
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

/** The readiness labels a row's meter names, in the meter's order. */
export function readinessMissing(row: AdminPostSummary): AdminPostSummary["readiness"]["missing"] {
    const missing = new Set(row.readiness.missing);
    return READINESS_CHECKS.filter((code) => missing.has(code));
}

/**
 * The Posts list columns (blog spec §5.2): the selection checkbox, the cover thumbnail with the
 * title over its `/blog/…` address, the display status (a scheduled post adds how soon), the
 * categories (the first, then «+n»), the reading time, the author with their avatar, the draft's
 * publish readiness (hidden by default), when it was first published and last updated, and the
 * row's quick actions (on hover or focus) before its menu. Rows are one fixed height. There is no
 * order column: the pin order is set by dragging in the pinned tab.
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
            size: 284,
            enableHiding: false,
            cell: ({ row }) => (
                <DataGridCellEntity
                    media={<DataGridCellImage src={row.original.cover_url} size={8} fit="cover" icon={FileText} />}
                    name={title(row.original)}
                    href={routes.posts.detail.generate({ id: row.original.id })}
                    secondary={<UrlPath path={postPath(row.original.slug)} prefixClassName="" />}
                />
            ),
        },
        {
            id: "status",
            header: t("table.status"),
            size: 140,
            cell: ({ row }) => {
                const at = row.original.display_status === "scheduled" ? row.original.scheduled_publish_at : null;
                return (
                    <span className="flex min-w-0 flex-col items-start">
                        <PostStatus
                            status={row.original.display_status}
                            unpublished={row.original.has_unpublished_changes}
                            scheduledAt={row.original.scheduled_publish_at}
                        />
                        {at === null ? null : (
                            <span className="truncate text-meta text-muted-foreground" data-testid="post-row-scheduled-in">
                                {formatRelativeTime(at, locale)}
                            </span>
                        )}
                    </span>
                );
            },
        },
        {
            id: "categories",
            header: t("table.categories"),
            size: 150,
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
            id: "reading",
            header: t("table.reading"),
            size: 96,
            cell: ({ row }) =>
                row.original.reading_minutes === null ? (
                    <span className="text-muted-foreground" aria-label={t("table.readingNone")}>
                        —
                    </span>
                ) : (
                    <span className="tabular-nums">
                        {t("table.readingMinutes", { count: formatNumber(row.original.reading_minutes, locale) })}
                    </span>
                ),
        },
        {
            id: "author",
            header: t("table.author"),
            size: 150,
            cell: ({ row }) => {
                const name = row.original.author_name;
                const id = row.original.author_user_id;
                return !name || id === null ? null : (
                    <span className="flex min-w-0 items-center gap-2" title={name}>
                        <UserAvatar
                            image={ctx.authorAvatar(id)}
                            displayName={name}
                            email=""
                            px={20}
                            letters={1}
                            className="size-5 shrink-0 text-[0.625rem]"
                        />
                        <span className="truncate">
                            <bdi>{name}</bdi>
                        </span>
                    </span>
                );
            },
        },
        {
            id: "readiness",
            header: t("table.readiness"),
            size: 120,
            cell: ({ row }) => <ReadinessCell row={row.original} t={t} locale={locale} />,
        },
        {
            id: "published",
            header: sortableHeader("published_at", t("table.published")),
            size: 140,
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
            cell: ({ row }) => (
                <div className="flex items-center justify-end gap-0.5">
                    <QuickActions row={row.original} ctx={ctx} />
                    <RowMenu row={row.original} ctx={ctx} title={title(row.original)} />
                </div>
            ),
            enableSorting: false,
            enableHiding: false,
            size: 148,
        },
    ];
}

/**
 * A row's draft readiness: six small cells (passed ones filled), with the failing checks named in a
 * tooltip (on hover or keyboard focus) and in its accessible name. Computed by the API from the
 * draft with the editor's own checks.
 */
function ReadinessCell({ row, t, locale }: { row: AdminPostSummary; t: PostColumnContext["t"]; locale: Locale }) {
    const { passed, total } = row.readiness;
    const missing = readinessMissing(row);
    const label = t("readiness.summary", { passed: formatNumber(passed, locale), total: formatNumber(total, locale) });
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <button
                        type="button"
                        className="flex cursor-default items-center gap-2 rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-ring"
                        aria-label={
                            missing.length === 0
                                ? label
                                : `${label}: ${missing.map((code) => t(`readiness.items.${code}`)).join("، ")}`
                        }
                        data-testid="post-row-readiness"
                        data-passed={passed}
                    />
                }
            >
                <span className="flex w-12 gap-0.5" aria-hidden="true">
                    {Array.from({ length: total }, (_, index) => (
                        <span
                            key={index}
                            className={
                                index < passed ? "h-1 flex-1 rounded-full bg-success" : "h-1 flex-1 rounded-full bg-border"
                            }
                        />
                    ))}
                </span>
                <span className="text-meta text-muted-foreground tabular-nums">{label}</span>
            </TooltipTrigger>
            <TooltipContent>
                {missing.length === 0 ? (
                    t("readiness.allGood")
                ) : (
                    <ul className="flex flex-col gap-0.5">
                        {missing.map((code) => (
                            <li key={code}>{t(`readiness.items.${code}`)}</li>
                        ))}
                    </ul>
                )}
            </TooltipContent>
        </Tooltip>
    );
}

/**
 * The row's quick actions, shown while the row is hovered or holds focus (always on touch): preview
 * the draft, open the live post on the shop (live posts only) and copy its address. A trashed row
 * has none. Each button stops its click from opening the row.
 */
function QuickActions({ row, ctx }: { row: AdminPostSummary; ctx: PostColumnContext }) {
    const { t } = ctx;
    const copy = useCopyToClipboard(t("feedback.addressCopied"));
    if (row.deleted_at !== null) return null;
    const liveUrl = ctx.storefrontUrl(row);
    const address = ctx.addressUrl(row);
    return (
        <div
            className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within/row:opacity-100 group-hover/row:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100"
            data-testid="post-row-quick"
        >
            <IconButton
                type="button"
                variant="ghost"
                size="xs"
                aria-label={t("actions.preview")}
                onClick={(event) => {
                    event.stopPropagation();
                    ctx.onPreview(row);
                }}
                data-testid="post-row-quick-preview"
            >
                <Eye aria-hidden="true" />
            </IconButton>
            {liveUrl === null ? null : (
                <IconButton
                    variant="ghost"
                    size="xs"
                    aria-label={t("actions.viewOnStore")}
                    render={
                        <a
                            href={liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t("actions.viewOnStore")}
                            onClick={(event) => event.stopPropagation()}
                        />
                    }
                    data-testid="post-row-quick-view"
                >
                    <ExternalLink aria-hidden="true" />
                </IconButton>
            )}
            {address === null ? null : (
                <IconButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={t("actions.copyAddress")}
                    onClick={(event) => {
                        event.stopPropagation();
                        copy(address);
                    }}
                    data-testid="post-row-quick-copy"
                >
                    <Copy aria-hidden="true" />
                </IconButton>
            )}
        </div>
    );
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
        <div className="flex items-center">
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
