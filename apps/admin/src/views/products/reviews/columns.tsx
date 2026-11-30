"use client";

import type { Locale } from "@calibra/shared/i18n";
import { BadgeCheck, CornerDownRight, Star, ThumbsDown, ThumbsUp } from "lucide-react";
import type { useTranslations } from "next-intl";
import type { ReactNode } from "react";

type TFunction = ReturnType<typeof useTranslations>;

import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Checkbox } from "#/components/ui/checkbox";
import { type ColumnDef, DataTableColumnHeader, type SortState } from "#/components/ui/data-grid";
import { formatDate, formatNumber, formatRelativeTime } from "#/lib/format";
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
                    <div className="flex flex-col">
                        <span className="flex items-center gap-1.5 font-medium">
                            <span className="truncate" dir="auto" title={r.reviewerName}>
                                {r.reviewerName}
                            </span>
                            {r.verified && (
                                <BadgeCheck className="size-3.5 shrink-0 text-success" aria-label={ctx.t("verifiedPurchase")} />
                            )}
                        </span>
                        {r.reviewerEmail.length > 0 && (
                            <button
                                type="button"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    void navigator.clipboard?.writeText(r.reviewerEmail);
                                    ctx.onCopyEmail?.(r.reviewerEmail);
                                }}
                                title={ctx.t("copyEmail")}
                                dir="ltr"
                                className="w-fit max-w-full truncate text-start text-muted-foreground text-xs hover:text-foreground"
                            >
                                {r.reviewerEmail}
                            </button>
                        )}
                    </div>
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
                        {Array.from({ length: 5 }).map((_, index) => (
                            <Star
                                // oxlint-disable-next-line react/no-array-index-key -- rating stars rendered in fixed order
                                key={index}
                                className={cn("size-3.5", index < r.rating ? "fill-current" : "stroke-current opacity-25")}
                                aria-hidden="true"
                            />
                        ))}
                    </span>
                );
            },
        },
        {
            id: "product",
            header: sortableHeader("product", ctx.t("columns.product")),
            size: 180,
            cell: ({ row }) => {
                const r = row.original;
                const label = productLabel(r, ctx.locale);
                return (
                    <Link
                        prefetch={false}
                        href={`/products/${r.productId}` as never}
                        dir="auto"
                        title={label}
                        className="block truncate text-start text-sm hover:text-primary hover:underline"
                    >
                        {label}
                    </Link>
                );
            },
        },
        {
            id: "body",
            header: staticHeader("body", ctx.t("columns.body")),
            size: 244,
            cell: ({ row }) => {
                const r = row.original;
                const isTrashed = r.status === "trash";
                const isApproved = r.status === "approved";
                return (
                    <div className="flex min-w-0 flex-col gap-2">
                        {r.title ? (
                            <p dir="auto" className="text-start font-semibold text-foreground text-sm">
                                {r.title}
                            </p>
                        ) : null}
                        <p
                            dir="auto"
                            className="line-clamp-3 whitespace-pre-line text-start text-foreground text-sm leading-relaxed"
                        >
                            {r.body}
                        </p>
                        {r.pros.length > 0 || r.cons.length > 0 ? (
                            <ul className="flex flex-col gap-0.5 text-start text-xs" aria-label={ctx.t("columns.prosCons")}>
                                {r.pros.map((pro) => (
                                    <li key={`p-${pro}`} dir="auto" className="text-success">
                                        + {pro}
                                    </li>
                                ))}
                                {r.cons.map((con) => (
                                    <li key={`c-${con}`} dir="auto" className="text-danger">
                                        − {con}
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        {r.reply !== null && r.reply.length > 0 && (
                            <div className="flex items-start gap-2 rounded-md border-primary/40 border-s-2 bg-muted/40 px-3 py-1.5">
                                <CornerDownRight className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <p dir="auto" className="line-clamp-2 text-start text-muted-foreground text-xs leading-relaxed">
                                    {r.reply}
                                </p>
                            </div>
                        )}
                        <div className="invisible flex min-w-0 items-center gap-x-1.5 overflow-hidden whitespace-nowrap text-xs opacity-0 transition-opacity group-focus-within/row:visible group-focus-within/row:opacity-100 group-hover/row:visible group-hover/row:opacity-100">
                            {joinInline(
                                isTrashed
                                    ? [
                                          ctx.onRestore !== undefined && (
                                              <InlineAction key="restore" onClick={() => ctx.onRestore?.(r)} tone="success">
                                                  {ctx.t("actions.restore")}
                                              </InlineAction>
                                          ),
                                          ctx.onDelete !== undefined && (
                                              <InlineAction key="delete" onClick={() => ctx.onDelete?.(r)} tone="danger">
                                                  {ctx.t("actions.delete")}
                                              </InlineAction>
                                          ),
                                      ]
                                    : [
                                          !isApproved && ctx.onApprove !== undefined && (
                                              <InlineAction key="approve" onClick={() => ctx.onApprove?.(r)} tone="success">
                                                  {ctx.t("actions.approve")}
                                              </InlineAction>
                                          ),
                                          isApproved && ctx.onUnapprove !== undefined && (
                                              <InlineAction key="unapprove" onClick={() => ctx.onUnapprove?.(r)}>
                                                  {ctx.t("actions.unapprove")}
                                              </InlineAction>
                                          ),
                                          ctx.onReply !== undefined && (
                                              <InlineAction key="reply" onClick={() => ctx.onReply?.(r)}>
                                                  {ctx.t("actions.reply")}
                                              </InlineAction>
                                          ),
                                          ctx.onQuickEdit !== undefined && (
                                              <InlineAction key="quickEdit" onClick={() => ctx.onQuickEdit?.(r)}>
                                                  {ctx.t("actions.quickEdit")}
                                              </InlineAction>
                                          ),
                                      ],
                            )}
                        </div>
                    </div>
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

interface InlineActionProps {
    onClick: () => void;
    tone?: "default" | "success" | "danger";
    children: React.ReactNode;
}

/**
 * Hover-revealed inline action link — visually quiet by default, picks up a tone-coloured hover
 * state. Mirrors the WordPress row-action strip beneath the review body.
 */
function InlineAction({ onClick, tone = "default", children }: InlineActionProps) {
    return (
        <button
            type="button"
            onClick={(event) => {
                event.stopPropagation();
                onClick();
            }}
            className={cn(
                "shrink-0 rounded text-muted-foreground transition-colors hover:underline",
                tone === "danger" && "hover:text-danger",
                tone === "success" && "hover:text-success",
                tone === "default" && "hover:text-foreground",
            )}
        >
            {children}
        </button>
    );
}

function InlineSep() {
    return <span className="size-1 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden="true" />;
}

/**
 * Lays the hover strip's actions out on one line with a dot between each pair. The strip holds
 * only the primary moderation actions; Spam and Trash stay in the row's ⋯ menu so the strip never
 * wraps inside the body cell.
 */
function joinInline(items: (ReactNode | false)[]): ReactNode[] {
    const present = items.filter((item): item is ReactNode => item !== false);
    return present.flatMap((item, index) => (index === 0 ? [item] : [<InlineSep key={`sep-${index}`} />, item]));
}
