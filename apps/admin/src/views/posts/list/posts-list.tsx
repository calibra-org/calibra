"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsString, parseAsStringEnum } from "nuqs";
import { memo, useCallback, useMemo, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { displayLocalized } from "#/components/localized/content-locale";
import { PageHeader } from "#/components/PageHeader";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import {
    buildDataGridToolbarLabels,
    DataGridToolbar,
    DataTable,
    type FacetedFilterDef,
    type Row,
    useColumnState,
    useSelectionState,
} from "#/components/ui/data-grid";
import { DataGridCellImage } from "#/components/ui/data-grid/cells";
import { FileText, Plus } from "#/icons";
import { formatDate, formatNumber } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { isLivePost, postPath, postTitle, storefrontPostUrl } from "#/lib/posts/post-helpers";
import { usePostCategories, usePostTags } from "#/lib/queries/post-taxonomy";
import { type AdminPostSummary, POST_TABS, type PostTab, usePostCounts, usePostsList } from "#/lib/queries/posts";
import { useTeamMembers } from "#/lib/queries/team";
import { routes } from "#/lib/routes";
import { useCan } from "#/lib/shop/shop-context";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { useListSort, useTableView } from "#/lib/table-view";
import { memberLabel } from "#/lib/team/member-label";
import { usePostPreviewOpener } from "#/views/posts/editor/use-post-preview";
import { PostStatus } from "#/views/posts/shared/post-status";
import { UrlPath } from "#/views/posts/shared/url-path";
import { usePostActions } from "#/views/posts/shared/use-post-actions";

import { PostBulkActions } from "./bulk-actions";
import { buildPostColumns, categoryLabels } from "./columns";
import { PinnedOrder } from "./pinned-order";
import { PostStatusTabs } from "./status-tabs";

const TABLE_ID = "admin.posts.list";
const POSTS_DEFAULT_PINNING = { start: ["select"], end: ["actions"] };
const DEFAULT_VISIBILITY = { updated: false, readiness: false };

/** Stable {@link useTableView} options (an inline literal would rebuild every setter each render). */
const TABLE_VIEW_OPTIONS = {
    initial: { limit: 25 },
    extras: {
        q: parseAsString.withDefault(""),
        status: parseAsStringEnum<PostTab>([...POST_TABS]).withDefault("all"),
        category: parseAsString.withDefault(""),
        tag: parseAsString.withDefault(""),
        author: parseAsString.withDefault(""),
    },
};

const getPostRowId = (row: AdminPostSummary) => String(row.id);

/** A facet's single value as an id, or `undefined` (an empty or malformed value is no filter). */
function facetId(value: string): number | undefined {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/**
 * Blog → Posts «نوشته‌ها» (blog spec §5.2): the shop's posts in a fill-height list with status tabs,
 * search and category / tag / author facets. The ⋯ menu duplicates, pins and trashes (restores and
 * deletes in the trash); bulk actions publish, hide, add a category or tag, and trash. The pinned
 * tab is the drag-and-drop pin order. Staff never see the actions that change a live post
 * (§3.2.1). A row opens the post in the editor; «نوشتهٔ تازه» creates one.
 */
export function PostsList() {
    const t = useTranslations("Posts");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const canPublish = useCan("posts.publish");
    const canSeeTeam = useCan("team.manage");
    const tv = useTableView(TABLE_VIEW_OPTIONS);
    const ui = useColumnState({
        id: TABLE_ID,
        defaultColumnVisibility: DEFAULT_VISIBILITY,
        defaultPinning: POSTS_DEFAULT_PINNING,
    });
    const selection = useSelectionState();
    const inPinned = tv.status === "pinned";

    const counts = usePostCounts();
    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/posts");
    const list = usePostsList({
        query: tv.query,
        q: tv.q,
        status: tv.status,
        categoryId: facetId(tv.category),
        tagId: facetId(tv.tag),
        authorId: facetId(tv.author),
    });

    const categories = usePostCategories();
    const tags = usePostTags();
    /**
     * The team list is admin-only (`team.manage`): it feeds the author facet, which staff do not get.
     * The author column reads each row's own `author_name`, so staff see who wrote what.
     */
    const members = useTeamMembers(canSeeTeam);
    const categoryNames = useMemo(
        () => new Map((categories.data ?? []).map((row) => [row.id, displayLocalized(row.name, mainLocale, mainLocale)])),
        [categories.data, mainLocale],
    );
    const authorNames = useMemo(
        () => new Map((members.data ?? []).map((member) => [member.id, memberLabel(member)])),
        [members.data],
    );
    const categoryName = useCallback((id: number) => categoryNames.get(id), [categoryNames]);
    const avatars = useMemo(() => new Map((members.data ?? []).map((member) => [member.id, member.avatar])), [members.data]);
    const authorAvatar = useCallback((id: number) => avatars.get(id), [avatars]);

    /** A selection never crosses tabs: the actions differ, and a trashed post has no business in All. */
    const setStatus = tv.setStatus;
    const clearSelection = selection.clearSelection;
    const changeTab = useCallback(
        (next: PostTab) => {
            clearSelection();
            setStatus(next);
        },
        [clearSelection, setStatus],
    );
    const actions = usePostActions();
    const { open: openPreview } = usePostPreviewOpener();
    const shop = useShopInfo();
    const storefrontOrigin = shop?.storefrontUrl ?? null;
    const router = useRouter();
    const openRow = useCallback(
        (row: AdminPostSummary) => router.push(routes.posts.detail.generate({ id: row.id }) as never),
        [router],
    );
    const [trashRow, setTrashRow] = useState<AdminPostSummary | null>(null);
    const [deleteRow, setDeleteRow] = useState<AdminPostSummary | null>(null);

    const columns = useMemo(
        () =>
            buildPostColumns({
                locale,
                contentLocale: mainLocale,
                sort,
                onSort: setSort,
                onHideColumn: (columnId) => ui.setColumnVisibility({ ...ui.columnVisibility, [columnId]: false }),
                sortLabels: { asc: t("sort.asc"), desc: t("sort.desc"), hide: t("sort.hide") },
                t: (key, values) => t(key, values),
                canPublish,
                categoryName,
                storefrontUrl: (row) =>
                    isLivePost(row) ? storefrontPostUrl(storefrontOrigin, row.slug, mainLocale === "en" ? "en" : "fa") : null,
                addressUrl: (row) => storefrontPostUrl(storefrontOrigin, row.slug, mainLocale === "en" ? "en" : "fa"),
                authorAvatar,
                onPreview: (row) => void openPreview(row.id),
                onDuplicate: (row) => void actions.duplicatePost(row.id),
                onPin: (row, pinned) => void actions.setPinned(row.id, pinned),
                onTrash: (row) => setTrashRow(row),
                onRestore: (row) => void actions.restorePost(row.id),
                onDelete: (row) => setDeleteRow(row),
            }),
        [
            locale,
            mainLocale,
            sort,
            setSort,
            ui,
            t,
            canPublish,
            categoryName,
            authorAvatar,
            actions,
            openPreview,
            storefrontOrigin,
        ],
    );

    const columnVisibilityItems = useMemo(
        () => [
            { id: "title", label: t("table.title"), canHide: false },
            { id: "status", label: t("table.status"), canHide: true },
            { id: "categories", label: t("table.categories"), canHide: true },
            { id: "reading", label: t("table.reading"), canHide: true },
            { id: "author", label: t("table.author"), canHide: true },
            { id: "readiness", label: t("table.readiness"), canHide: true },
            { id: "published", label: t("table.published"), canHide: true },
            { id: "updated", label: t("table.updated"), canHide: true },
        ],
        [t],
    );

    const facets = useMemo<FacetedFilterDef[]>(() => {
        const out: FacetedFilterDef[] = [
            {
                paramKey: "category",
                label: t("filters.category"),
                options: (categories.data ?? []).map((row) => ({
                    value: String(row.id),
                    label: `${"  ".repeat(row.depth)}${categoryNames.get(row.id) ?? ""}`,
                    count: row.post_count,
                })),
            },
            {
                paramKey: "tag",
                label: t("filters.tag"),
                options: (tags.data ?? []).map((row) => ({
                    value: String(row.id),
                    label: displayLocalized(row.name, mainLocale, mainLocale),
                    count: row.post_count,
                })),
            },
        ];
        if (canSeeTeam) {
            out.push({
                paramKey: "author",
                label: t("filters.author"),
                options: (members.data ?? []).map((member) => ({
                    value: String(member.id),
                    label: authorNames.get(member.id) ?? "",
                })),
            });
        }
        return out;
    }, [t, categories.data, categoryNames, tags.data, mainLocale, canSeeTeam, members.data, authorNames]);

    const facetValues = useMemo(() => {
        const one = (value: string) => (value === "" ? [] : [value]);
        return { category: one(tv.category), tag: one(tv.tag), author: one(tv.author) };
    }, [tv.category, tv.tag, tv.author]);
    const setFacetValues = useCallback(
        (key: string, values: string[]) => {
            const value = values.at(-1) ?? "";
            if (key === "category") tv.setCategory(value);
            else if (key === "tag") tv.setTag(value);
            else if (key === "author") tv.setAuthor(value);
        },
        [tv],
    );

    /**
     * A status tab is a place, not a filter: an empty tab says what it holds («پیش‌نویسی ندارید»),
     * and only a search or a facet reads "no matches".
     */
    const inTrash = tv.status === "trash";
    const narrowed = tv.q.length > 0 || tv.category !== "" || tv.tag !== "" || tv.author !== "";
    const hasActiveFilters = narrowed;
    const emptyLabels = useMemo(() => tabEmptyLabels(tv.status, t), [tv.status, t]);
    const clearFilters = useCallback(
        () => tv.resetFilters({ q: "", status: inTrash ? "trash" : "all", category: "", tag: "", author: "" }),
        [tv, inTrash],
    );

    const meta = list.data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };
    const renderCard = useCallback(
        (row: Row<AdminPostSummary>) => (
            <PostCard
                post={row.original}
                locale={locale}
                contentLocale={mainLocale}
                untitled={t("untitled")}
                categories={categoryLabels(row.original, categoryName)}
            />
        ),
        [locale, mainLocale, t, categoryName],
    );

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                primaryAction={
                    <Button variant="primary" size="sm" render={<Link href={routes.posts.create.generate() as never} />}>
                        <Plus aria-hidden="true" />
                        {t("newPost")}
                    </Button>
                }
            />

            <PostStatusTabs value={tv.status} onChange={changeTab} counts={counts.data} locale={locale} />

            {inPinned ? (
                <PinnedOrder contentLocale={mainLocale} />
            ) : (
                <DataTable<AdminPostSummary>
                    caption={t("title")}
                    data={list.data?.data ?? []}
                    columns={columns}
                    getRowId={getPostRowId}
                    meta={meta}
                    limitOptions={[10, 25, 50, 100]}
                    onPageChange={tv.setPage}
                    onLimitChange={tv.setLimit}
                    sort={sort}
                    onSortChange={setSort}
                    selectedIds={selection.selectedIds}
                    onSelectedIdsChange={selection.setSelected}
                    columnVisibility={ui.columnVisibility}
                    onColumnVisibilityChange={ui.setColumnVisibility}
                    columnOrder={ui.columnOrder}
                    onColumnOrderChange={ui.setColumnOrder}
                    stickyColumns={ui.columnPinning}
                    onColumnPinningChange={ui.setColumnPinning}
                    columnSizing={ui.columnSizing}
                    onColumnSizingChange={ui.setColumnSizing}
                    density={ui.density}
                    isLoading={list.isPending}
                    isRefetching={list.isPlaceholderData}
                    isError={list.isError}
                    onRetry={() => void list.refetch()}
                    onClearFilters={clearFilters}
                    hasActiveFilters={hasActiveFilters}
                    emptyIllustration="posts"
                    onRowOpen={openRow}
                    emptyAction={
                        !inTrash && tv.status !== "hidden" && !hasActiveFilters
                            ? { label: t("newPost"), onClick: () => router.push(routes.posts.create.generate() as never) }
                            : undefined
                    }
                    emptyAllClear={inTrash}
                    bulkActions={(bulk) => (
                        <PostBulkActions
                            selectedIds={bulk.selectedIds}
                            onSelect={selection.setSelected}
                            onClear={bulk.clearSelection}
                            tab={tv.status}
                        />
                    )}
                    renderCard={renderCard}
                    toolbar={
                        <DataGridToolbar
                            q={tv.q}
                            onQChange={tv.setQ}
                            facets={facets}
                            facetValues={facetValues}
                            onFacetValuesChange={setFacetValues}
                            columns={columnVisibilityItems}
                            columnVisibility={ui.columnVisibility}
                            onColumnVisibilityChange={ui.setColumnVisibility}
                            columnOrder={ui.columnOrder}
                            onColumnOrderChange={ui.setColumnOrder}
                            pinnedIds={ui.pinnedIds}
                            onReset={ui.reset}
                            density={ui.density}
                            onDensityChange={ui.setDensity}
                            onRefresh={() => void list.refetch()}
                            labels={buildDataGridToolbarLabels(t, t("search"))}
                        />
                    }
                    labels={{
                        empty: emptyLabels,
                        filtered: { title: t("empty.filteredTitle"), description: t("empty.filteredBody") },
                        clearFiltersLabel: t("toolbar.clearAll"),
                        errorTitle: t("errorTitle"),
                        errorRetry: t("errorRetry"),
                        pagination: {
                            rowsPerPage: t("pagination.rowsPerPage"),
                            showing: (from, to, total) =>
                                t("pagination.showing", {
                                    from: formatNumber(from, locale),
                                    to: formatNumber(to, locale),
                                    total: formatNumber(total, locale),
                                }),
                            selectedOf: (selected, total) =>
                                t("pagination.selectedOf", {
                                    selected: formatNumber(selected, locale),
                                    total: formatNumber(total, locale),
                                }),
                            first: t("pagination.first"),
                            previous: t("pagination.previous"),
                            next: t("pagination.next"),
                            last: t("pagination.last"),
                            pageOf: (page, lastPage) =>
                                t("pagination.pageOf", {
                                    page: formatNumber(page, locale),
                                    lastPage: formatNumber(lastPage, locale),
                                }),
                        },
                    }}
                    formatNumber={(value: number) => formatNumber(value, locale)}
                />
            )}

            <OverlayTarget target={trashRow} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setTrashRow(null)}
                        title={t("dialogs.trashTitle", { title: postTitle(row.title, mainLocale, t("untitled")) })}
                        description={t("dialogs.trashBody")}
                        confirmLabel={t("dialogs.trashConfirm")}
                        cancelLabel={tc("cancel")}
                        tone="warning"
                        onConfirm={() => actions.trashPost(row.id)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={deleteRow} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleteRow(null)}
                        title={t("dialogs.deleteTitle", { title: postTitle(row.title, mainLocale, t("untitled")) })}
                        description={t("dialogs.deleteBody")}
                        confirmLabel={t("dialogs.deleteConfirm")}
                        cancelLabel={tc("cancel")}
                        tone="danger"
                        onConfirm={() => actions.deletePost(row.id)}
                    />
                )}
            </OverlayTarget>
        </FillPage>
    );
}

/** What an empty status tab says: what it holds and how a post gets there. */
function tabEmptyLabels(tab: PostTab, t: (key: string) => string): { title: string; description: string } {
    const keys: Partial<Record<PostTab, string>> = {
        draft: "draft",
        scheduled: "scheduled",
        published: "published",
        hidden: "hidden",
        trash: "trash",
    };
    const key = keys[tab];
    if (key === undefined) return { title: t("empty.title"), description: t("empty.body") };
    return { title: t(`empty.${key}Title`), description: t(`empty.${key}Body`) };
}

/** The phone card for one post: cover, title, address, status, categories and the last update. */
const PostCard = memo(function PostCard({
    post,
    locale,
    contentLocale,
    untitled,
    categories,
}: {
    post: AdminPostSummary;
    locale: Locale;
    /** The language titles show in (the shop's main language). */
    contentLocale: string;
    untitled: string;
    categories: string[];
}) {
    return (
        <div className="flex gap-3">
            <DataGridCellImage src={post.cover_url} size={10} fit="cover" icon={FileText} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">
                    <bdi>{postTitle(post.title, contentLocale, untitled)}</bdi>
                </span>
                <span className="block truncate text-muted-foreground text-meta">
                    <UrlPath path={postPath(post.slug)} prefixClassName="" />
                </span>
                {categories.length > 0 ? (
                    <span className="block truncate text-muted-foreground text-meta">
                        <bdi>{categories.join("، ")}</bdi>
                    </span>
                ) : null}
                <div className="flex items-center justify-between gap-2 text-meta">
                    <PostStatus
                        status={post.display_status}
                        unpublished={post.has_unpublished_changes}
                        scheduledAt={post.scheduled_publish_at}
                    />
                    <span className="text-muted-foreground">{formatDate(post.updated_at, locale)}</span>
                </div>
            </div>
        </div>
    );
});
