"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";

import { useReviewVote } from "#/lib/client/use-review-vote";
import type { Review } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "../ui/styles";

/** Who is looking at the review list: whether they can vote, and which reviews are theirs. */
export interface ReviewViewer {
    productId: number;
    signedIn: boolean;
    customerId: number | null;
}

/**
 * "Was this review helpful?" — the count-then-thumb pair at the end of a review's footer (zeros
 * shown, Persian digits). Members vote: pressing a thumb votes, pressing it again takes the vote
 * back, the other thumb switches. The pressed thumb is filled in the accent colour
 * (`aria-pressed`). Guests are sent to sign in and come back to this review with the vote cast; on
 * the shopper's own review the thumbs are disabled with a short reason.
 */
export function ReviewVotes({ review, viewer, className }: { review: Review; viewer: ReviewViewer; className?: string }) {
    const t = useTranslations("reviews");
    const locale = useLocale();
    const errorId = useId();
    const ownId = useId();
    const own = viewer.customerId !== null && review.customer_id === viewer.customerId;
    const vote = useReviewVote({
        productId: viewer.productId,
        reviewId: review.id,
        initial: { likes: review.likes_count ?? 0, dislikes: review.dislikes_count ?? 0, mine: review.my_vote ?? null },
        signedIn: viewer.signedIn,
        own,
    });
    const describedBy = [own ? ownId : null, vote.error ? errorId : null].filter(Boolean).join(" ") || undefined;
    const thumbs = [
        { value: 1 as const, count: vote.likes, Icon: ThumbsUp, label: "voteHelpfulLabel" as const },
        { value: -1 as const, count: vote.dislikes, Icon: ThumbsDown, label: "voteUnhelpfulLabel" as const },
    ];
    return (
        <div className={cn("flex flex-col items-end gap-0.5", className)}>
            <fieldset className="inline-flex items-center gap-1">
                <legend className="sr-only">{t("voteQuestion")}</legend>
                {own ? (
                    <span id={ownId} className="me-1 text-caption text-muted-foreground">
                        {t("voteOwnShort")}
                        <span className="sr-only">: {t("voteOwn")}</span>
                    </span>
                ) : null}
                {thumbs.map(({ value, count, Icon, label }) => {
                    const pressed = vote.mine === value;
                    return (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={pressed}
                            aria-label={t(label, { formatted: formatNumber(count, locale) })}
                            aria-describedby={describedBy}
                            title={own ? t("voteOwn") : viewer.signedIn ? undefined : t("voteSignIn")}
                            disabled={own}
                            onClick={() => void vote.press(value)}
                            className={cn(
                                "inline-flex h-7 min-w-11 items-center justify-center gap-1 rounded-control px-2 text-caption font-medium tabular-nums transition-colors",
                                pressed
                                    ? "bg-accent-soft text-accent-ink"
                                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                                own && "cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground",
                                FOCUS_RING,
                            )}
                        >
                            <span aria-hidden="true">{formatNumber(count, locale)}</span>
                            <Icon aria-hidden="true" className={cn("size-3.5", pressed && "fill-current")} />
                        </button>
                    );
                })}
            </fieldset>
            <output id={errorId} aria-live="polite" className="text-caption text-danger-ink empty:hidden">
                {vote.error ?? ""}
            </output>
        </div>
    );
}
