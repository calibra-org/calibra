"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { rememberPendingReviewVote, voteReview } from "#/actions/reviews";
import { usePathname, useRouter } from "#/lib/i18n/navigation";
import { pressVote, projectVote, type ReviewVote, type ReviewVoteState, reviewAnchor } from "#/lib/review-votes";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/** How long a card waits for the shopper to stop tapping before it saves the final vote. */
export const REVIEW_VOTE_SETTLE_MS = 500;

export interface UseReviewVoteOptions {
    productId: number;
    reviewId: number;
    /** The server's counts and the viewer's own vote, as the review list rendered them. */
    initial: ReviewVoteState;
    signedIn: boolean;
    /** The viewer wrote this review: voting is refused (the buttons are disabled). */
    own: boolean;
}

/**
 * One review card's "helpful / not helpful" thumbs. Works in both templates (plain React state, no
 * query cache: the review list is server-rendered props, and the vote response carries the review's
 * authoritative counts, which become the new committed state).
 *
 * Optimistic + latest-wins: `press()` updates the numbers at once, and only when the shopper stops
 * tapping for {@link REVIEW_VOTE_SETTLE_MS} does one request go out — none when they ended where they
 * started (the settle-then-persist idea: an up → down → up burst is one write, not three, and the
 * per-shopper rate limit is never spent on indecision). A failure snaps back to the committed state
 * and reports a translated `error`. A guest's press is remembered and they are sent to sign in,
 * returning to this review (`#review-<id>`), where the vote is cast for them.
 */
export function useReviewVote({ productId, reviewId, initial, signedIn, own }: UseReviewVoteOptions) {
    const run = useActionRunner();
    const router = useRouter();
    const pathname = usePathname();
    const [committed, setCommitted] = useState<ReviewVoteState>(initial);
    const [pending, setPending] = useState<ReviewVote | undefined>(undefined);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** Bumped on every press and every save, so a save that lands late never clears a newer press. */
    const presses = useRef(0);

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    /** Mirrors of the state the timer callback reads, so a save that settles late never sees stale values. */
    const committedRef = useRef(committed);
    const pendingRef = useRef(pending);

    const persist = useCallback(
        async (desired: ReviewVote) => {
            timer.current = null;
            const ticket = ++presses.current;
            if (desired === committedRef.current.mine) {
                pendingRef.current = undefined;
                setPending(undefined);
                return;
            }
            setSaving(true);
            const result = await run(() => voteReview(productId, reviewId, desired));
            setSaving(false);
            if (result.ok) {
                committedRef.current = result.data;
                setCommitted(result.data);
                setError(null);
            } else {
                setError(result.error);
            }
            /** A press that came in while this one was saving stays pending (latest wins). */
            if (ticket === presses.current) {
                pendingRef.current = undefined;
                setPending(undefined);
            }
        },
        [productId, reviewId, run],
    );

    /** Make `desired` the vote (a toggle group reports the outcome itself: `null` = released). */
    const choose = useCallback(
        async (desired: ReviewVote) => {
            if (own) return;
            if (!signedIn) {
                if (desired === null) return;
                await rememberPendingReviewVote(productId, reviewId, desired);
                const next = `${pathname}#${reviewAnchor(reviewId)}`;
                router.push(routes.login.generate(undefined, { next: next }));
                return;
            }
            presses.current += 1;
            pendingRef.current = desired;
            setPending(desired);
            setError(null);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void persist(desired), REVIEW_VOTE_SETTLE_MS);
        },
        [own, pathname, persist, productId, reviewId, router, signedIn],
    );

    /** Press a thumb: the same thumb again takes the vote back, the other one switches. */
    const press = useCallback(
        (value: 1 | -1) => {
            const current = pendingRef.current === undefined ? committedRef.current.mine : pendingRef.current;
            return choose(pressVote(current, value));
        },
        [choose],
    );

    const shown = pending === undefined ? committed : projectVote(committed, pending);
    return { ...shown, press, choose, error, busy: saving || pending !== undefined };
}
