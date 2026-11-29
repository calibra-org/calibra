import { BadgeCheck, MessageSquareText, Star, Store } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { AccountReview, AwaitingReview } from "#/lib/account-data";
import type { PaginationMeta } from "#/lib/data";
import { formatDate, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

import { AccountPage, ItemThumb } from "../account/parts";
import { PendingReviewControls, WriteReviewButton } from "../account/review-form";
import { Badge } from "../ui/badge";
import { EmptyState } from "../ui/feedback";
import { LinkTabs } from "../ui/link-tabs";
import { Pager } from "../ui/pager";
import type { BadgeTone } from "../ui/styles";

export const REVIEW_TABS = ["awaiting", "pending", "approved", "rejected"] as const;
export type ReviewTab = (typeof REVIEW_TABS)[number];

const STATUS_TONE: Record<AccountReview["status"], BadgeTone> = { pending: "warning", approved: "success", rejected: "danger" };

/** A read-only five-star row with the score for screen readers. */
function Stars({ rating }: { rating: number }) {
    const t = useTranslations("reviews");
    return (
        <span className="inline-flex items-center gap-0.5">
            <span className="sr-only">{t("ratingStar", { count: rating })}</span>
            {[1, 2, 3, 4, 5].map((n) => (
                <Star
                    key={n}
                    aria-hidden="true"
                    className={cn("size-3.5", n <= rating ? "fill-star text-star" : "text-border-strong")}
                />
            ))}
        </span>
    );
}

/**
 * "My reviews": products from delivered orders still waiting for a review (write in a sheet), and
 * the shopper's own reviews by moderation status — editable and deletable while pending, with the
 * shop's reply when there is one.
 */
export function AccountReviewsView({
    tab,
    page,
    awaiting,
    reviews,
}: {
    tab: ReviewTab;
    page: number;
    awaiting: AwaitingReview[];
    reviews: { data: AccountReview[]; meta: PaginationMeta } | null;
}) {
    const t = useTranslations("myReviews");
    const locale = useLocale();
    return (
        <AccountPage title={t("title")}>
            <LinkTabs
                label={t("title")}
                active={tab}
                className="max-lg:-mt-4 max-lg:bg-surface"
                tabs={REVIEW_TABS.map((key) => ({
                    value: key,
                    label: t(`tabs.${key}`),
                    href: `/account/reviews?tab=${key}`,
                    count: key === "awaiting" ? awaiting.length : null,
                }))}
            />
            {tab === "awaiting" ? (
                awaiting.length === 0 ? (
                    <div className="rounded-tile border border-divider bg-surface">
                        <EmptyState icon={MessageSquareText} title={t("emptyAwaiting")} />
                    </div>
                ) : (
                    <ul className="grid gap-3 md:grid-cols-2">
                        {awaiting.map((row) => (
                            <li
                                key={`${row.order_number}-${row.product.id}`}
                                className="flex items-center gap-3 rounded-tile border border-divider bg-surface p-3"
                            >
                                <ItemThumb src={row.product.image_url} alt={row.product.name} size={72} />
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    <Link
                                        href={`/product/${row.product.id}`}
                                        className="line-clamp-2 text-body font-medium text-foreground hover:text-accent-ink"
                                    >
                                        {row.product.name}
                                    </Link>
                                    <p className="text-body-sm text-muted-foreground">
                                        {t("fromOrder", { number: localDigits(row.order_number, locale) })}
                                        {row.delivered_at
                                            ? ` · ${t("deliveredOn", { date: formatDate(row.delivered_at, locale) })}`
                                            : ""}
                                    </p>
                                    <div>
                                        <WriteReviewButton productId={row.product.id} productName={row.product.name} />
                                    </div>
                                </div>
                            </li>
                        ))}
                    </ul>
                )
            ) : !reviews || reviews.data.length === 0 ? (
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState icon={MessageSquareText} title={t(`empty.${tab}`)} />
                </div>
            ) : (
                <ul className="flex flex-col gap-3">
                    {reviews.data.map((review) => (
                        <li key={review.id} className="flex flex-col gap-3 rounded-tile border border-divider bg-surface p-4">
                            <div className="flex gap-3">
                                <ItemThumb src={review.product?.image_url ?? null} alt={review.product?.name ?? ""} size={56} />
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    {review.product ? (
                                        <Link
                                            href={`/product/${review.product.id}`}
                                            className="line-clamp-1 text-body font-medium text-foreground hover:text-accent-ink"
                                        >
                                            {review.product.name}
                                        </Link>
                                    ) : null}
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Stars rating={review.rating} />
                                        <Badge tone={STATUS_TONE[review.status]}>{t(`status.${review.status}`)}</Badge>
                                        {review.verified ? (
                                            <Badge tone="success" icon={<BadgeCheck aria-hidden="true" className="size-3" />}>
                                                {t("verified")}
                                            </Badge>
                                        ) : null}
                                        <span className="text-body-sm text-muted-foreground">
                                            {formatDate(review.created_at, locale)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                            <div>
                                {review.title ? <p className="text-body font-bold text-foreground">{review.title}</p> : null}
                                <p className="text-body leading-7 whitespace-pre-line text-foreground">{review.body}</p>
                            </div>
                            {review.pros.length > 0 || review.cons.length > 0 ? (
                                <div className="grid gap-2 text-body-sm sm:grid-cols-2">
                                    <ul className="flex flex-col gap-0.5">
                                        {review.pros.map((p) => (
                                            <li key={p} className="flex gap-1.5 text-foreground">
                                                <span aria-hidden="true" className="font-bold text-success-ink">
                                                    +
                                                </span>
                                                {p}
                                            </li>
                                        ))}
                                    </ul>
                                    <ul className="flex flex-col gap-0.5">
                                        {review.cons.map((c) => (
                                            <li key={c} className="flex gap-1.5 text-foreground">
                                                <span aria-hidden="true" className="font-bold text-danger-ink">
                                                    −
                                                </span>
                                                {c}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ) : null}
                            {review.reply ? (
                                <div className="rounded-tile bg-muted p-3 text-body">
                                    <p className="mb-1 flex items-center gap-1.5 text-body-sm font-bold text-muted-foreground">
                                        <Store aria-hidden="true" className="size-4" />
                                        {t("shopReply")}
                                    </p>
                                    <p className="leading-7 text-foreground">{review.reply.body}</p>
                                </div>
                            ) : null}
                            {review.editable ? (
                                <PendingReviewControls
                                    reviewId={review.id}
                                    productName={review.product?.name ?? t("title")}
                                    initial={{
                                        rating: review.rating,
                                        title: review.title ?? "",
                                        body: review.body,
                                        pros: review.pros,
                                        cons: review.cons,
                                        recommended: review.recommended,
                                    }}
                                />
                            ) : null}
                        </li>
                    ))}
                </ul>
            )}
            {reviews ? (
                <Pager
                    page={page}
                    lastPage={reviews.meta.lastPage}
                    hrefFor={(next) => `/account/reviews?tab=${tab}&page=${next}`}
                />
            ) : null}
        </AccountPage>
    );
}
