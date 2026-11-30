import { BadgeCheck, CircleMinus, CirclePlus, MessageSquareReply, ThumbsDown, ThumbsUp } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { Review } from "#/lib/data";
import { formatDate, formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Stars } from "../product/stars";

/**
 * One review: stars, title, body, pros (+) / cons (−), recommendation, read-only like/dislike
 * counts, the reviewer (verified buyer badge) and date (Solar Hijri in Persian), and the shop's
 * reply. `clamp` caps the body for the horizontal mobile scroller.
 */
export function ReviewCard({ review, clamp = false, className }: { review: Review; clamp?: boolean; className?: string }) {
    const t = useTranslations("reviews");
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const pros = review.pros ?? [];
    const cons = review.cons ?? [];
    const likes = review.likes_count ?? 0;
    const dislikes = review.dislikes_count ?? 0;
    return (
        <article className={cn("flex flex-col gap-2.5", className)} data-testid="review">
            <div className="flex items-center gap-2">
                <Stars rating={review.rating} label={t("average", { rating: formatNumber(review.rating, locale) })} />
                {review.recommended !== null && review.recommended !== undefined ? (
                    <span
                        className={cn(
                            "inline-flex items-center gap-1 text-caption font-bold",
                            review.recommended ? "text-success-ink" : "text-danger-ink",
                        )}
                    >
                        {review.recommended ? (
                            <ThumbsUp aria-hidden="true" className="size-3.5" />
                        ) : (
                            <ThumbsDown aria-hidden="true" className="size-3.5" />
                        )}
                        {review.recommended ? t("recommended") : t("notRecommended")}
                    </span>
                ) : null}
            </div>
            {review.title ? (
                <h3 className="text-body font-bold text-foreground">
                    <bdi>{review.title}</bdi>
                </h3>
            ) : null}
            <p className={cn("text-body leading-7 whitespace-pre-line text-foreground", clamp && "line-clamp-4")}>
                {review.body}
            </p>
            {pros.length > 0 || cons.length > 0 ? (
                <div className="flex flex-col gap-1 text-body-sm">
                    {pros.length > 0 ? (
                        <ul aria-label={t("pros")} className="flex flex-col gap-1">
                            {pros.map((pro) => (
                                <li key={pro} className="flex items-start gap-1.5 text-foreground">
                                    <CirclePlus aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-success-ink" />
                                    {pro}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                    {cons.length > 0 ? (
                        <ul aria-label={t("cons")} className="flex flex-col gap-1">
                            {cons.map((con) => (
                                <li key={con} className="flex items-start gap-1.5 text-foreground">
                                    <CircleMinus aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-danger-ink" />
                                    {con}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </div>
            ) : null}
            <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                <span className="font-medium text-foreground">{review.reviewer_name}</span>
                {review.verified ? (
                    <span className="inline-flex items-center gap-1 rounded-pill bg-success-soft px-1.5 py-0.5 font-bold text-success-ink">
                        <BadgeCheck aria-hidden="true" className="size-3" />
                        {tp("buyer")}
                    </span>
                ) : null}
                <span aria-hidden="true">·</span>
                <time dateTime={review.created_at ?? undefined}>{formatDate(review.created_at, locale)}</time>
                {likes > 0 || dislikes > 0 ? (
                    <span className="ms-auto inline-flex items-center gap-3">
                        <span className="sr-only">{tp("votes", { likes, dislikes })}</span>
                        <span aria-hidden="true" className="inline-flex items-center gap-1">
                            <ThumbsUp className="size-3.5" />
                            {formatNumber(likes, locale)}
                        </span>
                        <span aria-hidden="true" className="inline-flex items-center gap-1">
                            <ThumbsDown className="size-3.5" />
                            {formatNumber(dislikes, locale)}
                        </span>
                    </span>
                ) : null}
            </div>
            {review.reply ? (
                <div className="rounded-e-control border-s-2 border-accent bg-accent-soft/50 px-3 py-2 text-body-sm">
                    <p className="mb-1 flex items-center gap-1.5 font-bold text-accent-ink">
                        <MessageSquareReply aria-hidden="true" className="size-3.5" />
                        {t("shopReply")}
                    </p>
                    <p className="leading-6 whitespace-pre-line text-foreground">{review.reply.body}</p>
                </div>
            ) : null}
        </article>
    );
}
