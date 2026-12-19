"use client";

import { MAX_PINNED_POSTS } from "@raayti/composer/post";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { DataTable } from "#/components/DataTable";
import { EmptyState } from "#/components/empty-state";
import { DataGridCellDate, DataGridCellEntity, DataGridCellImage } from "#/components/ui/data-grid/cells";
import { FileText, Info } from "#/icons";
import { formatNumber } from "#/lib/format";
import { postPath, postTitle } from "#/lib/posts/post-helpers";
import { type AdminPostSummary, usePinnedPosts, useReorderPins } from "#/lib/queries/posts";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";
import { useCan } from "#/lib/shop/shop-context";
import { PostStatus } from "#/views/posts/shared/post-status";
import { UrlPath } from "#/views/posts/shared/url-path";

/** Stable empty list so the order hook's committed ids don't change identity while loading. */
const NO_POSTS: AdminPostSummary[] = [];

/**
 * The «سنجاق‌شده» tab (blog spec §5.2): every pinned post (at most 50) in the order the blog shows
 * them. Admins and owners drag rows to reorder (settle-then-persist through `POST posts/pins/reorder`,
 * which needs `posts.publish`); staff see the order read-only. Pinning and unpinning happen from a
 * row's menu in the other tabs.
 */
export function PinnedOrder({ contentLocale }: { contentLocale: string }) {
    const t = useTranslations("Posts");
    const locale = useLocale() as Locale;
    const canReorder = useCan("posts.publish");
    const pinned = usePinnedPosts();
    const reorder = useReorderPins();
    const order = useSortableOrder({
        items: pinned.data ?? NO_POSTS,
        getId: (row: AdminPostSummary) => row.id,
        persist: reorder.mutateAsync,
    });
    const title = (row: AdminPostSummary) => postTitle(row.title, contentLocale, t("untitled"));
    const count = pinned.data?.length ?? 0;

    return (
        <>
            {count > 0 ? (
                <p className="flex items-start gap-2 text-muted-foreground text-ui" data-testid="posts-pinned-hint">
                    <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span className="flex-1">{canReorder ? t("pinned.hint") : t("pinned.readOnly")}</span>
                    <span className="shrink-0 text-meta">
                        {t("pinned.limit", { count: formatNumber(count, locale), max: formatNumber(MAX_PINNED_POSTS, locale) })}
                    </span>
                </p>
            ) : null}
            <DataTable<AdminPostSummary>
                stackOnMobile
                rows={order.ordered}
                getRowKey={(row) => row.id}
                isLoading={pinned.isPending}
                sortable={
                    canReorder
                        ? {
                              id: "post-pins",
                              getLabel: title,
                              onReorder: (ids) => order.reorder(ids as number[]),
                              disabled: order.isSaving,
                          }
                        : undefined
                }
                emptyState={
                    <EmptyState
                        size="page"
                        illustration="posts"
                        title={t("pinned.emptyTitle")}
                        description={t("pinned.emptyBody")}
                    />
                }
                columns={[
                    {
                        id: "title",
                        header: t("table.title"),
                        card: "title",
                        lines: 2,
                        cell: (row) => (
                            <div className="w-72 min-w-0 sm:w-96">
                                <DataGridCellEntity
                                    media={<DataGridCellImage src={row.cover_url} size={8} fit="cover" icon={FileText} />}
                                    name={title(row)}
                                    secondary={<UrlPath path={postPath(row.slug)} prefixClassName="" />}
                                />
                            </div>
                        ),
                    },
                    {
                        id: "status",
                        header: t("table.status"),
                        cell: (row) => (
                            <PostStatus
                                status={row.display_status}
                                unpublished={row.has_unpublished_changes}
                                scheduledAt={row.scheduled_publish_at}
                            />
                        ),
                    },
                    {
                        id: "published",
                        header: t("table.published"),
                        cell: (row) =>
                            row.published_at === null ? null : (
                                <DataGridCellDate value={row.published_at} locale={locale} relative={false} />
                            ),
                    },
                ]}
            />
        </>
    );
}
