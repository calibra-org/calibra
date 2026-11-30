"use client";

import type { Locale } from "@calibra/shared/i18n";
import type { useTranslations } from "next-intl";

type TFunction = ReturnType<typeof useTranslations>;

import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef, DataTableColumnHeader, type SortState } from "#/components/ui/data-grid";
import { BadgeCheck, CornerDownRight, Star, ThumbsDown, ThumbsUp } from "#/icons";
import { formatDate, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import type { AdminReview, ReviewStatus } from "#/lib/types";
import { cn } from "#/lib/utils";

import { ProductThumb } from "./product-thumb";
import { type RowActionHandlers, RowActions } from "./row-actions";

export const reviewStatusTone: Record<ReviewStatus, StatusTone> = {
    pending: "warning",
    approved: "success",
    spam: "danger",
    trash: "neutral",
};

interface ColumnContext extends RowActionHandlers {
    locale: Locale;
    sort: SortState | undefined;
    onSort: (next: SortState | undefined) => void;
    onHideColumn: (columnId: string) => void;
    onToggleQuickEdit: (rowId: string) => void;
    t: TFunction;
    statusT: TFunction;
    sortLabels: { asc: string; desc: string; hide: string };
}

/**
 * Builds the table's column set. Lives in its own module so the page composition stays readable
 * and Storybook-ish smoke tests can mount the columns in isolation.
 */
export function buildReviewColumns(ctx: ColumnContext): ColumnDef<AdminReview>[] {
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
    const staticHeader = (columnId: string, title: string) => () => (
        <DataTableColumnHeader
            columnId={columnId}
            title={title}
            canSort={false}
            sort={ctx.sort}
            onSort={ctx.onSort}
            labels={ctx.sortLabels}
        />
    );

    return [
        {
            id: "select",
            meta: {
                headerClassName: "!px-2 sticky start-0 z-20 bg-muted",
                cellClassName: "!px-2 sticky start-0 z-10 bg-card",
            },
            header: ({ table }) => {
                const all = table.getIsAllRowsSelected();
                const some = table.getIsSomeRowsSelected();
                return (
                    <Checkbox
                        checked={all}
                        indeterminate={!all && some}
                        onCheckedChange={(value) => table.toggleAllRowsSelected(value === true)}
                        aria-label={ctx.t("selectAll")}
                    />
                );
            },
            cell: ({ row }) => (
                <Checkbox
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(value === true)}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={ctx.t("selectRow")}
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 44,
            minSize: 44,
        },
        {
            id: "reviewer",
            header: sortableHeader("reviewer", ctx.t("columns.reviewer")),
            size: 170,
            cell: ({ row }) => {
                const r = row.original;
                return (
                    <span className="flex min-w-0 items-center gap-1.5 font-medium">
                        <span className="truncate" dir="auto" title={r.reviewerName}>
                            {r.reviewerName}
                        </span>
                        {r.verified && (
                            <BadgeCheck className="size-3.5 shrink-0 text-success" aria-label={ctx.t("verifiedPurchase")} />
                        )}
                    </span>
                );
            },
        },
        {
            id: "product",
            header: sortableHeader("product", ctx.t("columns.product")),
            size: 200,
            cell: ({ row }) => {
                const r = row.original;
                const label = productLabel(r, ctx.locale);
                return (
                    <Link
                        prefetch={false}
                        href={`/products/${r.productId}` as never}
                        title={label}
                        onClick={(event) => event.stopPropagation()}
                        className="flex min-w-0 items-center gap-2 text-sm hover:text-primary hover:underline"
                    >
                        <ProductThumb src={r.productImage} />
                        <bdi className="truncate">{label}</bdi>
                    </Link>
                );
            },
        },
        {
            id: "rating",
            header: sortableHeader("rating", ctx.t("columns.rating")),
            size: 124,
            cell: ({ row }) => {
                const r = row.original;
                return (
                    <span role="img" className="inline-flex items-center gap-0.5 text-warning" aria-label={`${r.rating} / 5`}>
                        {[1, 2, 3, 4, 5].map((value) => (
                            <Star
                                key={value}
                                className={cn("size-3.5", value <= r.rating ? "fill-current" : "stroke-current opacity-25")}
                                aria-hidden="true"
                            />
                        ))}
                    </span>
                );
            },
        },
        {
            id: "body",
            header: staticHeader("body", ctx.t("columns.body")),
            size: 320,
            /**
             * One line, always: the title (bold) then the body, cut with an ellipsis. The full review,
             * pros / cons and the reply thread open in the detail sheet on row click.
             */
            cell: ({ row }) => {
                const r = row.original;
                const excerpt = reviewExcerpt(r);
                return (
                    <p dir="auto" title={excerpt} className="flex min-w-0 items-center gap-1.5 text-start text-sm">
                        {r.reply !== null && r.reply.length > 0 ? (
                            <CornerDownRight className="size-3.5 shrink-0 text-primary" aria-label={ctx.t("detail.hasReply")} />
                        ) : null}
                        <span className="truncate">
                            {r.title !== null && r.title.length > 0 ? <span className="font-semibold">{r.title} · </span> : null}
                            <span className="text-muted-foreground">{r.body}</span>
                        </span>
                    </p>
                );
            },
            enableSorting: false,
        },
        {
            id: "status",
            header: staticHeader("status", ctx.t("columns.status")),
            size: 132,
            minSize: 132,
            cell: ({ row }) => (
                <StatusBadge tone={reviewStatusTone[row.original.status]}>{ctx.statusT(row.original.status)}</StatusBadge>
            ),
            enableSorting: false,
        },
        {
            id: "likes_count",
            header: sortableHeader("likes_count", ctx.t("columns.votes")),
            size: 112,
            minSize: 112,
            cell: ({ row }) => {
                const { likesCount, dislikesCount } = row.original;
                const likes = formatNumber(likesCount, ctx.locale);
                const dislikes = formatNumber(dislikesCount, ctx.locale);
                return (
                    <span className="inline-flex items-center gap-2.5 whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                        <span className="sr-only">{ctx.t("columns.votesLabel", { likes, dislikes })}</span>
                        <span
                            aria-hidden="true"
                            className={cn("inline-flex items-center gap-1", likesCount > 0 && "text-foreground")}
                        >
                            <ThumbsUp className="size-3.5" aria-hidden="true" />
                            {likes}
                        </span>
                        <span
                            aria-hidden="true"
                            className={cn("inline-flex items-center gap-1", dislikesCount > 0 && "text-foreground")}
                        >
                            <ThumbsDown className="size-3.5" aria-hidden="true" />
                            {dislikes}
                        </span>
                    </span>
                );
            },
        },
        {
            id: "date",
            header: sortableHeader("date", ctx.t("columns.date")),
            size: 156,
            minSize: 156,
            cell: ({ row }) => (
                <time
                    dateTime={row.original.createdAt}
                    title={formatDate(row.original.createdAt, ctx.locale)}
                    className="whitespace-nowrap text-muted-foreground text-xs"
                >
                    {formatRelativeTime(row.original.createdAt, ctx.locale)}
                </time>
            ),
        },
        {
            id: "actions",
            meta: { headerClassName: "!px-2", cellClassName: "!px-2 sticky end-0 bg-card" },
            header: () => (
                <span className="sr-only" aria-hidden="true">
                    {ctx.t("columns.actions")}
                </span>
            ),
            cell: ({ row }) => (
                <RowActions
                    review={row.original}
                    onApprove={ctx.onApprove}
                    onUnapprove={ctx.onUnapprove}
                    onMarkSpam={ctx.onMarkSpam}
                    onUnspam={ctx.onUnspam}
                    onReply={ctx.onReply}
                    onQuickEdit={ctx.onQuickEdit}
                    onTrash={ctx.onTrash}
                    onRestore={ctx.onRestore}
                    onDelete={ctx.onDelete}
                    onCopyEmail={ctx.onCopyEmail}
                    onCopyId={ctx.onCopyId}
                    onOpenProduct={ctx.onOpenProduct}
                />
            ),
            enableSorting: false,
            enableHiding: false,
            size: 56,
            minSize: 56,
        },
    ];
}

/**
 * Product cell label: the active locale's name, then the other locale's name, then `#id` — a
 * product translated into only one language still reads as a name rather than a bare id.
 */
export function productLabel(review: AdminReview, locale: Locale): string {
    const other: Locale = locale === "fa" ? "en" : "fa";
    const name = review.productName[locale] || review.productName[other];
    return name.length > 0 ? name : `#${review.productId}`;
}

/** The one-line excerpt a row shows (and its `title`): the headline, then the body. */
export function reviewExcerpt(review: AdminReview): string {
    const body = review.body.replace(/\s+/g, " ").trim();
    return review.title !== null && review.title.length > 0 ? `${review.title} · ${body}` : body;
}
