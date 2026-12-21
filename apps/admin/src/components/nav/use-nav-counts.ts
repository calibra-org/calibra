"use client";

import { useQuery } from "@tanstack/react-query";

import { type OrderCountsEnvelope, orderCountsQuery } from "#/lib/queries/orders";
import { usePostCommentsPendingCount } from "#/lib/queries/post-comments";
import { returnCountsQuery } from "#/lib/queries/returns";
import { supportCountsQuery } from "#/lib/queries/support";
import { useReviewPendingCount } from "#/lib/reviews/queries";

import type { NavCountKey } from "./nav-config";

/** A minute is fresh enough for a nav hint; the orders list keeps its own 15s polling. */
const NAV_COUNT_STALE_MS = 60_000;

/**
 * The action counts the sidebar shows on its sub-items (spec §6.11.2): orders being processed,
 * return requests, reviews and blog comments waiting for moderation, and support tickets waiting on the shop. Each reuses the list page's query key, so the
 * sidebar and the tab strips share one cache. No polling here: a minute's staleness plus a refetch on
 * window focus. A count is `undefined` until it is known (and on error), and the chip stays hidden.
 */
export function useNavCounts(): Partial<Record<NavCountKey, number>> {
    const orders = useQuery<OrderCountsEnvelope, Error, number>({
        ...orderCountsQuery,
        select: (payload) => payload.data.processing,
        staleTime: NAV_COUNT_STALE_MS,
        refetchOnWindowFocus: true,
    });
    const returns = useQuery({
        ...returnCountsQuery,
        select: (payload) => payload.data.requested,
        staleTime: NAV_COUNT_STALE_MS,
        refetchOnWindowFocus: true,
    });
    const reviews = useReviewPendingCount({ staleTime: NAV_COUNT_STALE_MS, refetchOnWindowFocus: true });
    const comments = usePostCommentsPendingCount({ staleTime: NAV_COUNT_STALE_MS, refetchOnWindowFocus: true });
    /** Every member may use support (no capability), so the chip never needs a gate. */
    const support = useQuery({
        ...supportCountsQuery,
        select: (payload) => payload.data.awaiting_you,
        staleTime: NAV_COUNT_STALE_MS,
        refetchOnWindowFocus: true,
    });
    return {
        ordersProcessing: orders.data,
        returnsRequested: returns.data,
        reviewsPending: reviews.data,
        postCommentsPending: comments.data,
        supportAwaiting: support.data,
    };
}

/** The chip text: Persian digits through `format`, capped at «۹۹+»; `null` hides the chip (0 or unknown). */
export function navCountLabel(count: number | undefined, format: (value: number) => string): string | null {
    if (count === undefined || count <= 0) return null;
    return count > 99 ? `${format(99)}+` : format(count);
}
