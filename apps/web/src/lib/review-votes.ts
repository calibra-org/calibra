/** A shopper's "was this review helpful?" vote: `1` helpful, `-1` not helpful, `null` none. */
export type ReviewVote = 1 | -1 | null;

/** The counts a review card shows plus the viewer's own vote. */
export interface ReviewVoteState {
    likes: number;
    dislikes: number;
    mine: ReviewVote;
}

/** Pressing a thumb: the same thumb again takes the vote back, the other thumb switches to it. */
export function pressVote(current: ReviewVote, pressed: 1 | -1): ReviewVote {
    return current === pressed ? null : pressed;
}

/**
 * The counts as they will be once `next` is saved, starting from the server's `committed` state —
 * the optimistic numbers the card shows while the vote settles. Never below zero.
 */
export function projectVote(committed: ReviewVoteState, next: ReviewVote): ReviewVoteState {
    const side = (vote: ReviewVote, wanted: 1 | -1) => (vote === wanted ? 1 : 0);
    return {
        likes: Math.max(0, committed.likes + side(next, 1) - side(committed.mine, 1)),
        dislikes: Math.max(0, committed.dislikes + side(next, -1) - side(committed.mine, -1)),
        mine: next,
    };
}

/** A review's id as the in-page anchor sign-in returns to (`#review-12`). */
export function reviewAnchor(reviewId: number): string {
    return `review-${reviewId}`;
}

/** The review id a `#review-12` hash points at, or `null`. */
export function reviewIdFromHash(hash: string): number | null {
    const match = /^#?review-(\d+)$/.exec(hash);
    if (!match) return null;
    const id = Number(match[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}
