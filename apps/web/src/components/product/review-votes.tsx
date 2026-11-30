"use client";

import { cn } from "@calibra/shared";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";

import { useReviewVote } from "#/lib/client/use-review-vote";
import type { Review } from "#/lib/data";
import { formatNumber } from "#/lib/format";

/**
 * "Was this review helpful?" for the starter template's review list: the question, then a
 * "helpful" and a "not helpful" button with their counts. Members vote (press again to take it
 * back, the other button switches); guests are sent to sign in and come back with the vote cast;
 * the shopper's own review shows the counts with the buttons disabled and says why.
 */
export function ReviewVotes({
    review,
    productId,
    signedIn,
    customerId,
}: {
    review: Review;
    productId: number;
    signedIn: boolean;
    customerId: number | null;
}) {
    const t = useTranslations("reviews");
    const locale = useLocale();
    const questionId = useId();
    const noteId = useId();
    const own = customerId !== null && review.customer_id === customerId;
    const vote = useReviewVote({
        productId,
        reviewId: review.id,
        initial: { likes: review.likes_count ?? 0, dislikes: review.dislikes_count ?? 0, mine: review.my_vote ?? null },
        signedIn,
        own,
    });
    const buttons = [
        { value: 1 as const, count: vote.likes, Icon: ThumbsUp, text: t("voteHelpful"), label: "voteHelpfulLabel" as const },
        {
            value: -1 as const,
            count: vote.dislikes,
            Icon: ThumbsDown,
            text: t("voteUnhelpful"),
            label: "voteUnhelpfulLabel" as const,
        },
    ];
    return (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span id={questionId}>{t("voteQuestion")}</span>
            <fieldset aria-labelledby={questionId} className="flex items-center gap-1.5">
                {buttons.map(({ value, count, Icon, text, label }) => {
                    const pressed = vote.mine === value;
                    return (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={pressed}
                            aria-label={t(label, { formatted: formatNumber(count, locale) })}
                            aria-describedby={own || vote.error ? noteId : undefined}
                            title={own ? t("voteOwn") : signedIn ? undefined : t("voteSignIn")}
                            disabled={own}
                            onClick={() => void vote.press(value)}
                            className={cn(
                                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 font-semibold tabular-nums transition-colors focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
                                pressed
                                    ? "border-accent bg-accent-soft text-accent-ink"
                                    : "border-border bg-surface text-foreground hover:border-accent",
                                own && "cursor-not-allowed opacity-50 hover:border-border",
                            )}
                        >
                            <Icon aria-hidden="true" className={cn("size-3.5", pressed && "fill-current")} />
                            <span aria-hidden="true">{text}</span>
                            <span aria-hidden="true">{formatNumber(count, locale)}</span>
                        </button>
                    );
                })}
            </fieldset>
            <output id={noteId} aria-live="polite" className={cn("block w-full empty:hidden", vote.error && "text-danger-ink")}>
                {vote.error ?? (own ? t("voteOwn") : "")}
            </output>
        </div>
    );
}
