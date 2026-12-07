"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { routes } from "#/lib/routes";

type TFunction = ReturnType<typeof useTranslations>;

import type { StatusTone } from "#/components/StatusBadge";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef, DataTableColumnHeader, type SortState } from "#/components/ui/data-grid";
import {
    DataGridCellAvatar,
    DataGridCellDate,
    DataGridCellImage,
    DataGridCellRating,
    DataGridCellStatus,
    SECONDARY_LINE_CLASS,
} from "#/components/ui/data-grid/cells";
import { BadgeCheck, CornerDownRight, Package, ThumbsDown, ThumbsUp } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import type { AdminReview, ReviewStatus } from "#/lib/types";
import { cn } from "#/lib/utils";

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
                headerClassName: "!px-2 sticky start-0 z-20",
                cellClassName: "!px-2 sticky start-0 z-10 bg-inherit [background-image:inherit]",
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
            header: staticHeader("reviewer", ctx.t("columns.reviewer")),
            /** A 28px one-initial avatar, the name (the row's anchor) with the neutral verified glyph, over the email. */
            meta: { lines: 2 },
            size: 176,
            cell: ({ row }) => <ReviewerCell review={row.original} verifiedLabel={ctx.t("verifiedPurchase")} />,
        },
        {
            id: "product",
            header: staticHeader("product", ctx.t("columns.product")),
            size: 180,
            cell: ({ row }) => {
                const r = row.original;
                const label = productLabel(r, ctx.locale);
                return (
                    <Link
                        prefetch={false}
                        href={routes.products.detail.generate({ id: r.productId }) as never}
                        title={label}
                        onClick={(event) => event.stopPropagation()}
                        className="flex min-w-0 items-center gap-2.5 text-foreground text-ui underline-offset-4 hover:underline"
                    >
                        <DataGridCellImage src={r.productImage} size={8} icon={Package} />
                        <bdi className="truncate">{label}</bdi>
                    </Link>
                );
            },
        },
        {
            id: "rating",
            header: sortableHeader("rating", ctx.t("columns.rating")),
            size: 96,
            minSize: 96,
            /** Five 12px stars, no digit (CELLS.md kind 11): the score reads at a glance down the column. */
            cell: ({ row }) => <DataGridCellRating value={row.original.rating} locale={ctx.locale} />,
        },
        {
            id: "body",
            header: staticHeader("body", ctx.t("columns.body")),
            size: 228,
            /**
             * The headline over a one-line excerpt of the body (no headline: the body alone). The full
             * review, pros / cons and the reply thread open in the detail sheet on row click.
             */
            meta: { lines: 2 },
            cell: ({ row }) => (
                <ReviewBodyCell
                    review={row.original}
                    repliedLabel={ctx.t(row.original.replyDraft ? "detail.draftReply" : "detail.hasReply")}
                />
            ),
            enableSorting: false,
        },
        {
            id: "status",
            header: staticHeader("status", ctx.t("columns.status")),
            size: 116,
            minSize: 116,
            cell: ({ row }) => (
                <DataGridCellStatus tone={reviewStatusTone[row.original.status]}>
                    {ctx.statusT(row.original.status)}
                </DataGridCellStatus>
            ),
            enableSorting: false,
        },
        {
            id: "likes_count",
            header: sortableHeader("likes_count", ctx.t("columns.votes")),
            size: 104,
            minSize: 104,
            /** Blank when nobody voted (most reviews): a column of zeros says nothing (restraint rule 7). */
            cell: ({ row }) => {
                const { likesCount, dislikesCount } = row.original;
                if (likesCount === 0 && dislikesCount === 0) return null;
                const likes = formatNumber(likesCount, ctx.locale);
                const dislikes = formatNumber(dislikesCount, ctx.locale);
                return (
                    <span className="inline-flex items-center gap-2.5 whitespace-nowrap text-ui tabular-nums">
                        <span className="sr-only">{ctx.t("columns.votesLabel", { likes, dislikes })}</span>
                        <span
                            aria-hidden="true"
                            className={cn(
                                "inline-flex items-center gap-1",
                                likesCount > 0 ? "font-medium text-foreground" : "text-muted-foreground",
                            )}
                        >
                            <ThumbsUp className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            {likes}
                        </span>
                        <span
                            aria-hidden="true"
                            className={cn(
                                "inline-flex items-center gap-1",
                                dislikesCount > 0 ? "font-medium text-foreground" : "text-muted-foreground",
                            )}
                        >
                            <ThumbsDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            {dislikes}
                        </span>
                    </span>
                );
            },
        },
        {
            id: "date",
            header: sortableHeader("created_at", ctx.t("columns.date")),
            size: 124,
            minSize: 124,
            cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={ctx.locale} />,
        },
        {
            id: "actions",
            meta: { headerClassName: "!px-2", cellClassName: "!px-2 sticky end-0 bg-inherit [background-image:inherit]" },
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

/**
 * The reviewer entity (CELLS.md kind 3): a 28px one-initial avatar, the name at 500 (the row's anchor)
 * with a neutral verified-purchase glyph, over the email in LTR. A review without a name shows the
 * muted «بی‌نام» over the email; the email is never promoted to the name.
 */
function ReviewerCell({ review, verifiedLabel }: { review: AdminReview; verifiedLabel: string }) {
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            <DataGridCellAvatar name={review.reviewerName} size={7} />
            <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1">
                    <ReviewerName name={review.reviewerName} />
                    {review.verified ? (
                        <span title={verifiedLabel} className="inline-flex shrink-0 text-muted-foreground">
                            <BadgeCheck className="size-3.5" aria-hidden="true" />
                            <span className="sr-only">{verifiedLabel}</span>
                        </span>
                    ) : null}
                </span>
                {/** An LTR line, so a long address truncates at its end and keeps the local part readable. */}
                {review.reviewerEmail ? (
                    <span dir="ltr" className={cn(SECONDARY_LINE_CLASS, "text-end")} title={review.reviewerEmail}>
                        {review.reviewerEmail}
                    </span>
                ) : null}
            </span>
        </span>
    );
}

function ReviewerName({ name }: { name: string }) {
    const t = useTranslations("DataGrid.cells");
    if (name.trim() === "") return <span className="truncate text-muted-foreground text-ui">{t("unnamed")}</span>;
    return (
        <span className="truncate font-medium text-foreground text-ui" dir="auto" title={name}>
            {name}
        </span>
    );
}

/**
 * The review's headline (foreground) over a muted one-line excerpt, with the replied mark before it;
 * the mark turns warning while the reply is an AI app's draft no shopper sees yet.
 */
function ReviewBodyCell({ review, repliedLabel }: { review: AdminReview; repliedLabel: string }) {
    const body = review.body.replace(/\s+/g, " ").trim();
    const hasTitle = review.title !== null && review.title.length > 0;
    const replied = review.reply !== null && review.reply.length > 0;
    return (
        <span className="flex min-w-0 items-center gap-1.5" title={reviewExcerpt(review)}>
            {replied ? (
                <span
                    className={cn("inline-flex shrink-0", review.replyDraft ? "text-warning" : "text-muted-foreground")}
                    title={review.replyDraft ? repliedLabel : undefined}
                >
                    <CornerDownRight className="size-3.5" aria-hidden="true" />
                    <span className="sr-only">{repliedLabel}</span>
                </span>
            ) : null}
            <span className="flex min-w-0 flex-col" dir="auto">
                <span className="truncate text-foreground text-ui">{hasTitle ? review.title : body}</span>
                {hasTitle && body.length > 0 ? <span className={SECONDARY_LINE_CLASS}>{body}</span> : null}
            </span>
        </span>
    );
}
