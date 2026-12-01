"use client";

import { Info, ThumbsDown, ThumbsUp } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";

import { usePdpViewer } from "#/lib/client/use-pdp-viewer";
import { useReviewVote } from "#/lib/client/use-review-vote";
import type { Review } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import type { ReviewVote } from "#/lib/review-votes";
import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "../ui/styles";
import { Toggle, ToggleGroup } from "../ui/toggle";
import { Tooltip } from "../ui/tooltip";

/** Who is looking at the review list: whether they can vote, and which reviews are theirs. */
export interface ReviewViewer {
    productId: number;
    signedIn: boolean;
    customerId: number | null;
}

type Thumb = "helpful" | "unhelpful";

const TO_VOTE: Record<Thumb, 1 | -1> = { helpful: 1, unhelpful: -1 };

function toThumb(vote: ReviewVote): Thumb | null {
    if (vote === 1) return "helpful";
    if (vote === -1) return "unhelpful";
    return null;
}

/**
 * "Was this review helpful?" — the count-then-thumb pair at the end of a review's footer (zeros
 * shown, Persian digits), on the bazaar `ToggleGroup` (Base UI: one pressed at most, `aria-pressed`,
 * arrow keys). Members vote: pressing a thumb votes, pressing it again takes the vote back, the other
 * thumb switches; the pressed thumb fills with the accent. Guests are sent to sign in (the tooltip
 * says so) and come back to this review with the vote cast. On the shopper's own review the group is
 * disabled, with a visible "your review" note and the reason in a tooltip.
 */
export function ReviewVotes({ review, viewer, className }: { review: Review; viewer: ReviewViewer; className?: string }) {
    /**
     * The cached page's reviews carry no `my_vote`; the shopper's own votes arrive with the page's
     * viewer hole. Keyed by it, so the toggle starts over from the shopper's real vote when it lands.
     */
    const mine = usePdpViewer(viewer.productId).myVotes[review.id] ?? review.my_vote ?? null;
    return <ReviewVotesFor key={String(mine)} review={{ ...review, my_vote: mine }} viewer={viewer} className={className} />;
}

function ReviewVotesFor({ review, viewer, className }: { review: Review; viewer: ReviewViewer; className?: string }) {
    const t = useTranslations("reviews");
    const locale = useLocale();
    const errorId = useId();
    const own = viewer.customerId !== null && review.customer_id === viewer.customerId;
    const vote = useReviewVote({
        productId: viewer.productId,
        reviewId: review.id,
        initial: { likes: review.likes_count ?? 0, dislikes: review.dislikes_count ?? 0, mine: review.my_vote ?? null },
        signedIn: viewer.signedIn,
        own,
    });
    const thumbs = [
        { value: "helpful" as const, count: vote.likes, Icon: ThumbsUp, label: "voteHelpfulLabel" as const },
        { value: "unhelpful" as const, count: vote.dislikes, Icon: ThumbsDown, label: "voteUnhelpfulLabel" as const },
    ];
    const pressed = toThumb(vote.mine);
    return (
        <div className={cn("flex flex-col items-end gap-0.5", className)}>
            <div className="inline-flex items-center gap-1">
                {own ? (
                    /** Disabled toggles get no hover or focus, so the reason hangs off the "your review" note. */
                    <Tooltip content={t("voteOwn")}>
                        <button
                            type="button"
                            aria-label={t("voteOwn")}
                            className={cn(
                                "inline-flex items-center gap-1 rounded-control px-1 text-caption text-muted-foreground",
                                FOCUS_RING,
                            )}
                        >
                            <Info aria-hidden="true" className="size-3.5" />
                            {t("voteOwnShort")}
                        </button>
                    </Tooltip>
                ) : null}
                <Tooltip content={own || viewer.signedIn ? null : t("voteSignIn")}>
                    <span className="rounded-control">
                        <ToggleGroup<Thumb>
                            value={pressed}
                            onValueChange={(next) => void vote.choose(next === null ? null : TO_VOTE[next])}
                            label={t("voteQuestion")}
                            disabled={own}
                        >
                            {thumbs.map(({ value, count, Icon, label }) => (
                                <Toggle key={value} value={value} label={t(label, { formatted: formatNumber(count, locale) })}>
                                    <span aria-hidden="true">{formatNumber(count, locale)}</span>
                                    <Icon aria-hidden="true" className={cn("size-3.5", pressed === value && "fill-current")} />
                                </Toggle>
                            ))}
                        </ToggleGroup>
                    </span>
                </Tooltip>
            </div>
            <output id={errorId} aria-live="polite" className="text-caption text-danger-ink empty:hidden">
                {vote.error ?? ""}
            </output>
        </div>
    );
}
