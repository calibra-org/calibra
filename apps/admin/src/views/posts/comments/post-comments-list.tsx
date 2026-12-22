"use client";

import { FillPage, OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { parseAsString } from "nuqs";
import { memo, useCallback, useMemo, useState } from "react";

import { CountTabs } from "#/components/CountTabs";
import { ListScopeBar, ScopeMedia } from "#/components/list-scope/list-scope-bar";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import {
    buildDataGridToolbarLabels,
    buildFilterChips,
    DataGridToolbar,
    DataTable,
    type FacetedFilterDef,
    type Row,
    useColumnState,
    useSelectionState,
} from "#/components/ui/data-grid";
import { toast } from "#/components/ui/toast";
import { CheckCircle2, Newspaper, ShieldAlert, Trash2, XCircle } from "#/icons";
import { apiErrorMessage } from "#/lib/api-errors";
import { formatNumber, formatRelativeTime } from "#/lib/format";
import {
    type AdminPostComment,
    type AdminPostCommentBulkAction,
    type AdminPostCommentStatus,
    bulkActionsFor,
    COMMENT_STATUS_TONE,
    COMMENT_TABS,
    type CommentTab,
    commentTab,
} from "#/lib/posts/comments";
import {
    useBulkPostComments,
    useDeletePostComment,
    useModeratePostComment,
    usePostCommentCounts,
    usePostCommentsList,
} from "#/lib/queries/post-comments";
import { usePost, usePostsList } from "#/lib/queries/posts";
import { routes } from "#/lib/routes";
import {
    type FacetColumnMap,
    scopeIdFrom,
    useFacetValuesFromQuery,
    useListSort,
    useSetFacetValue,
    useTableView,
    withoutScope,
} from "#/lib/table-view";

import { buildPostCommentColumns } from "./columns";
import { postCommentSheet } from "./comment-sheet-definition";
import { ModerationSettingsButton } from "./moderation-dialog";

const TABLE_ID = "admin.posts.comments";
const DEFAULT_PINNING = { start: ["select"], end: ["actions"] };

/** Stable {@link useTableView} options (an inline literal would rebuild every setter each render). */
const TABLE_VIEW_OPTIONS = { initial: { limit: 25 }, extras: { q: parseAsString.withDefault("") } };

/** The post facet projects onto `filter[]=post_id:in:…`; one post alone is the scope instead. */
const FACET_COLUMN_MAP: FacetColumnMap = { post: { field: "post_id", op: "in" } };

/** The posts the facet offers: the newest hundred that have public comments. */
const FACET_POSTS_QUERY = { page: 1, limit: 100, filter: [], filterOr: [], sort: [] };

const NO_ROWS: AdminPostComment[] = [];
const getRowId = (row: AdminPostComment) => String(row.id);

const BULK_ICON: Record<AdminPostCommentBulkAction, typeof CheckCircle2> = {
    approve: CheckCircle2,
    reject: XCircle,
    spam: ShieldAlert,
    delete: Trash2,
};

/**
 * Blog → Comments «دیدگاه‌ها»: the moderation queue of the shop's blog comments in a fill-height
 * list. Status tabs (all, waiting, approved, rejected, spam) with counts, the folded search over the
 * text and the author, a post facet, bulk approve / reject / spam / delete per tab, and a row menu.
 * A row opens the `posts.comment` sheet (the thread, moderation and the shop's reply). The editor's
 * link scopes the queue to one post (`filter[]=post_id:in:<id>`, shown by the scope bar). The header
 * holds the shop's moderation setting.
 */
export function PostCommentsList() {
    const t = useTranslations("PostComments");
    const reasons = useTranslations("Common.reasons");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const tv = useTableView(TABLE_VIEW_OPTIONS);
    const ui = useColumnState({ id: TABLE_ID, defaultPinning: DEFAULT_PINNING });
    const selection = useSelectionState();
    const { sort, setSort } = useListSort(tv.query.sort, tv.setSort, "admin/post_comments");
    const list = usePostCommentsList(tv.query, tv.q);
    const counts = usePostCommentCounts(tv.query, tv.q);
    const moderate = useModeratePostComment();
    const remove = useDeletePostComment();
    const bulk = useBulkPostComments();
    const detail = postCommentSheet.useSheet();
    const [focusReply, setFocusReply] = useState(false);
    const [deleting, setDeleting] = useState<readonly AdminPostComment[] | null>(null);

    const tab: CommentTab = useMemo(
        () => commentTab(tv.query.filter.find((f) => f.field === "status" && f.op === "eq")?.value),
        [tv.query.filter],
    );
    const onTabChange = useCallback(
        (next: string) => {
            selection.clearSelection();
            const others = tv.query.filter.filter((f) => f.field !== "status");
            tv.setFilter(next === "any" ? others : [...others, { field: "status", op: "eq", value: next }]);
        },
        [tv, selection],
    );

    const postScopeId = scopeIdFrom(tv.query.filter, "post_id");
    const scopedPost = usePost(postScopeId);
    const clearScope = useCallback(() => tv.setFilter(withoutScope(tv.query.filter, "post_id")), [tv]);

    const facetPosts = usePostsList({ query: FACET_POSTS_QUERY });
    const facetValues = useFacetValuesFromQuery(tv.query, FACET_COLUMN_MAP);
    const setFacetValues = useSetFacetValue(tv.query, tv.setFilter, FACET_COLUMN_MAP);
    const facets: FacetedFilterDef[] = useMemo(() => {
        if (postScopeId !== null) return [];
        const options = (facetPosts.data?.data ?? [])
            .filter((post) => post.comments_count > 0)
            .map((post) => ({
                value: String(post.id),
                label: <bdi>{post.title.fa || post.title.en || t("table.untitledPost")}</bdi>,
                count: post.comments_count,
            }));
        return [{ paramKey: "post", label: t("toolbar.post"), multiple: true, options }];
    }, [facetPosts.data, postScopeId, t]);

    const rows = list.data?.data ?? NO_ROWS;
    const meta = list.data?.meta ?? { page: tv.query.page, limit: tv.query.limit, total: 0, lastPage: 1 };
    postCommentSheet.usePublishSequence(useMemo(() => rows.map((row) => ({ id: row.id })), [rows]));

    const openDetail = useCallback(
        (row: AdminPostComment, reply = false) => {
            setFocusReply(reply);
            detail.open({ id: row.id });
        },
        [detail],
    );

    const onModerate = useCallback(
        (row: AdminPostComment, status: AdminPostCommentStatus) =>
            moderate.mutateAsync({ id: row.id, status }).then(
                () => toast.add({ title: t(`toast.${status}`), timeout: 2500, data: { tone: "success" } }),
                (error: unknown) =>
                    toast.add({ title: apiErrorMessage(error) ?? t("toast.failed"), timeout: 5000, data: { tone: "error" } }),
            ),
        [moderate, t],
    );

    const columns = useMemo(
        () =>
            buildPostCommentColumns({
                locale,
                sort,
                onSort: setSort,
                onHideColumn: (columnId) => ui.setColumnVisibility({ ...ui.columnVisibility, [columnId]: false }),
                sortLabels: { asc: t("sort.asc"), desc: t("sort.desc"), hide: t("sort.hide") },
                t: (key, values) => t(key, values),
                statusLabel: (status) => t(`status.${status}`),
                onModerate: (row, status) => void onModerate(row, status),
                onReply: (row) => openDetail(row, true),
                onDelete: (row) => setDeleting([row]),
            }),
        [locale, sort, setSort, ui, t, onModerate, openDetail],
    );
    const columnVisibilityItems = useMemo(
        () => [
            { id: "comment", label: t("table.comment"), canHide: false },
            { id: "post", label: t("table.post"), canHide: true },
            { id: "status", label: t("table.status"), canHide: true },
            { id: "likes_count", label: t("table.votes"), canHide: true },
            { id: "created_at", label: t("table.created"), canHide: true },
        ],
        [t],
    );
    const columnVisibility = useMemo(
        () => (postScopeId === null ? ui.columnVisibility : { ...ui.columnVisibility, post: false }),
        [postScopeId, ui.columnVisibility],
    );

    const filterChips = useMemo(
        () =>
            buildFilterChips({
                q: tv.q,
                onQChange: tv.setQ,
                facets,
                facetValues,
                onFacetValuesChange: setFacetValues,
            }),
        [tv.q, tv.setQ, facets, facetValues, setFacetValues],
    );
    const facetCount = postScopeId === null ? (facetValues.post?.length ?? 0) : 0;
    const hasActiveFilters = tv.q.length > 0 || facetCount > 0;
    const clearAll = useCallback(() => {
        tv.setQ("");
        tv.setFilter(tv.query.filter.filter((f) => f.field === "status" || (postScopeId !== null && f.field === "post_id")));
    }, [tv, postScopeId]);
    /** Nothing waiting (or no spam) with nothing else narrowing it is good news, not "no results". */
    const clearQueue = (tab === "pending" || tab === "spam") && !hasActiveFilters ? tab : undefined;

    const renderCard = useCallback(
        (row: Row<AdminPostComment>) => (
            <CommentCard comment={row.original} locale={locale} statusLabel={t(`status.${row.original.status}`)} />
        ),
        [locale, t],
    );

    const runBulk = async (action: AdminPostCommentBulkAction, ids: number[]) => {
        try {
            const result = await bulk.mutateAsync({ action, ids });
            selection.clearSelection();
            toast.add({
                title: t("bulk.done", {
                    count: result.succeeded,
                    formatted: formatNumber(result.succeeded, locale),
                }),
                description: result.failed > 0 ? t("bulk.failed", { count: formatNumber(result.failed, locale) }) : undefined,
                timeout: 3500,
                data: { tone: result.failed > 0 ? "warning" : "success" },
            });
        } catch (error) {
            toast.add({ title: apiErrorMessage(error) ?? t("toast.failed"), timeout: 5000, data: { tone: "error" } });
        }
    };

    const confirmDelete = async (targets: readonly AdminPostComment[]) => {
        if (targets.length > 1) {
            await runBulk(
                "delete",
                targets.map((row) => row.id),
            );
            return;
        }
        const target = targets[0];
        if (target === undefined) return;
        try {
            await remove.mutateAsync(target.id);
            if (detail.params?.id === target.id) detail.close();
            toast.add({ title: t("delete.done"), timeout: 2500, data: { tone: "success" } });
        } catch (error) {
            toast.add({ title: apiErrorMessage(error) ?? tc("deleteFailed"), timeout: 5000, data: { tone: "error" } });
        }
    };

    const postHref = postScopeId === null ? undefined : routes.posts.detail.generate({ id: postScopeId });
    const subtitle =
        list.data === undefined ? t("subtitle") : t("total", { count: formatNumber(counts.data?.any ?? meta.total, locale) });

    return (
        <FillPage className="gap-3">
            <PageHeader
                title={postScopeId === null ? t("title") : t("scope.title")}
                subtitle={subtitle}
                back={postHref === undefined ? undefined : { href: postHref, label: t("scope.back") }}
                actions={<ModerationSettingsButton />}
            />

            {postScopeId === null ? null : (
                <ListScopeBar
                    label={t("scope.kind")}
                    name={
                        scopedPost.data === undefined ? undefined : (
                            <bdi>{scopedPost.data.title.fa || t("table.untitledPost")}</bdi>
                        )
                    }
                    href={postHref}
                    media={<ScopeMedia src={scopedPost.data?.cover_url ?? undefined} icon={<Newspaper />} />}
                    summary={counts.data === undefined ? undefined : t("total", { count: formatNumber(counts.data.any, locale) })}
                    clearLabel={t("scope.showAll")}
                    onClear={clearScope}
                />
            )}

            <CountTabs
                aria-label={t("title")}
                value={tab}
                onChange={onTabChange}
                locale={locale}
                tabs={COMMENT_TABS.map((value) => ({ key: value, label: t(`status.${value}`), count: counts.data?.[value] }))}
            />

            <DataTable<AdminPostComment>
                caption={t("title")}
                data={rows}
                columns={columns}
                getRowId={getRowId}
                meta={meta}
                limitOptions={[10, 25, 50, 100]}
                onPageChange={tv.setPage}
                onLimitChange={tv.setLimit}
                sort={sort}
                onSortChange={setSort}
                selectedIds={selection.selectedIds}
                onSelectedIdsChange={selection.setSelected}
                columnVisibility={columnVisibility}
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
                onClearFilters={clearAll}
                hasActiveFilters={hasActiveFilters}
                emptyIllustration="reviews"
                emptyAllClear={clearQueue !== undefined}
                activeFilterChips={filterChips}
                expandedRowId={detail.params === null ? undefined : String(detail.params.id)}
                onExpandedRowIdChange={(rowId) => {
                    const row = rowId === undefined ? undefined : rows.find((item) => String(item.id) === rowId);
                    if (row === undefined) detail.close();
                    else openDetail(row);
                }}
                onRowOpen={(row) => openDetail(row)}
                bulkActions={(state) => {
                    const ids = rows.filter((row) => state.selectedIds.has(String(row.id))).map((row) => row.id);
                    return (
                        <div className="flex flex-wrap items-center gap-2">
                            {bulkActionsFor(tab).map((action) => {
                                const Icon = BULK_ICON[action];
                                return (
                                    <Button
                                        key={action}
                                        type="button"
                                        size="sm"
                                        tone={action === "delete" ? "danger" : undefined}
                                        disabled={bulk.isPending}
                                        disabledReason={ids.length === 0 ? reasons("selectOne") : undefined}
                                        onClick={() =>
                                            action === "delete"
                                                ? setDeleting(rows.filter((row) => ids.includes(row.id)))
                                                : void runBulk(action, ids)
                                        }
                                    >
                                        <Icon aria-hidden="true" />
                                        {t(`bulk.${action}`)}
                                    </Button>
                                );
                            })}
                        </div>
                    );
                }}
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
                    empty:
                        clearQueue === undefined
                            ? postScopeId === null
                                ? { title: t("empty.title"), description: t("empty.body") }
                                : { title: t("scope.emptyTitle"), description: t("scope.emptyBody") }
                            : { title: t(`empty.${clearQueue}Title`), description: t(`empty.${clearQueue}Body`) },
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

            <OverlayTarget target={deleting} identity={(targets) => targets.map((row) => row.id).join(",")}>
                {(targets, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={
                            targets.length === 1
                                ? t("delete.title", { name: (targets[0] as AdminPostComment).author_name })
                                : t("delete.titleMany", { count: formatNumber(targets.length, locale) })
                        }
                        description={t("delete.body")}
                        confirmLabel={t("delete.confirm")}
                        cancelLabel={tc("cancel")}
                        tone="danger"
                        onConfirm={() => confirmDelete(targets)}
                    />
                )}
            </OverlayTarget>
            <postCommentSheet.Host focusReply={focusReply} onDelete={(comment) => setDeleting([comment])} />
        </FillPage>
    );
}

/** The phone card for one comment: author, status, date, a two-line excerpt and its post. */
const CommentCard = memo(function CommentCard({
    comment,
    locale,
    statusLabel,
}: {
    comment: AdminPostComment;
    locale: Locale;
    statusLabel: string;
}) {
    return (
        <article className="flex min-w-0 flex-col gap-1">
            <header className="flex items-center justify-between gap-2">
                <bdi className="truncate font-medium">{comment.author_name}</bdi>
                <StatusBadge tone={COMMENT_STATUS_TONE[comment.status]}>{statusLabel}</StatusBadge>
            </header>
            <p dir="auto" className="line-clamp-2 text-start text-muted-foreground text-ui">
                {comment.body}
            </p>
            <div className="flex items-center justify-between gap-2 text-meta text-muted-foreground">
                <bdi className="min-w-0 truncate">{comment.post?.title ?? ""}</bdi>
                <time dateTime={comment.created_at} className="shrink-0">
                    {formatRelativeTime(comment.created_at, locale)}
                </time>
            </div>
        </article>
    );
});
