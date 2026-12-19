"use client";

import { type InfiniteData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { deleteComment, editComment, postComment, voteComment } from "#/actions/post-comments";
import type { ActionResult } from "#/actions/result";
import {
    addComment,
    type AnyComment,
    type CommentSort,
    mapComment,
    type PostComment,
    type PostCommentPage,
    publicWeight,
    withCount,
} from "#/lib/blog/comments";
import { pressVote, projectVote, type ReviewVote, type ReviewVoteState } from "#/lib/review-votes";
import { useActionRunner } from "#/lib/use-action";

import { fetchBff } from "./bff";
import { keys } from "./keys";
import { useSession } from "./use-session";

type Pages = InfiniteData<PostCommentPage, number>;

/** How long a comment waits for the shopper to stop tapping its thumbs before it saves the vote. */
export const COMMENT_VOTE_SETTLE_MS = 500;

/**
 * Whether `ref` has come near the viewport (within 800px): the list is read only then, so a reader
 * who never scrolls that far costs no request. A `#comments` link scrolls the section into view,
 * which counts too.
 */
export function useNearViewport(ref: React.RefObject<HTMLElement | null>): boolean {
    const [near, setNear] = useState(false);
    useEffect(() => {
        const element = ref.current;
        if (near || !element) return;
        const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), {
            rootMargin: "800px 0px",
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [near, ref]);
    return near;
}

/** Focuses `ref` once after mount (a form opened by a tap: reply, edit). */
export function useFocusOnMount(ref: React.RefObject<HTMLElement | null>, on = true): void {
    useEffect(() => {
        if (on) ref.current?.focus();
    }, [on, ref]);
}

/**
 * A post's comment threads, read in the browser through `GET /api/posts/{id}/comments` (the page
 * shell stays cached and anonymous). One infinite list per sort; a sign-in or sign-out starts a new
 * one (the viewer's votes and pending comments differ). Writes go through `src/actions/post-comments`
 * and their answers are written into every cached list of the post, so nothing is refetched.
 */
export function usePostComments(postId: number, sort: CommentSort, enabled: boolean) {
    const locale = useLocale();
    const { session, known } = useSession();
    const viewer = session ? `member:${session.phone ?? session.name ?? "1"}` : "guest";
    const query = useInfiniteQuery<PostCommentPage, Error, Pages, readonly unknown[], number>({
        queryKey: keys.postComments.list(postId, sort, viewer, locale),
        queryFn: ({ pageParam, signal }) => {
            const params = new URLSearchParams({ locale, sort, page: String(pageParam) });
            return fetchBff<PostCommentPage>(`/api/posts/${postId}/comments?${params.toString()}`, signal);
        },
        initialPageParam: 1,
        getNextPageParam: (last) => (last.meta.page < last.meta.last_page ? last.meta.page + 1 : undefined),
        enabled: enabled && known,
        staleTime: 30_000,
    });
    const pages = query.data?.pages ?? [];
    return {
        threads: pages.flatMap((page) => page.data),
        pending: pages[0]?.pending ?? [],
        meta: pages[0]?.meta ?? null,
        /** When the list was read: the clock relative dates count from (no render-time clock read). */
        readAt: query.dataUpdatedAt,
        isLoading: query.isPending && query.fetchStatus !== "idle",
        isError: query.isError && pages.length === 0,
        refetch: query.refetch,
        hasNextPage: query.hasNextPage,
        fetchNextPage: query.fetchNextPage,
        isFetchingNextPage: query.isFetchingNextPage,
    };
}

/** Writes for one post's comments, each patching every cached list of the post with the API's answer. */
export function useCommentWrites(postId: number) {
    const client = useQueryClient();
    const run = useActionRunner();

    const patch = useCallback(
        (change: (page: PostCommentPage, index: number) => PostCommentPage) => {
            client.setQueriesData<Pages>({ queryKey: keys.postComments.all(postId) }, (data) =>
                data ? { ...data, pages: data.pages.map((page, index) => change(page, index)) } : data,
            );
        },
        [client, postId],
    );

    const create = useCallback(
        async (body: string, parentId: number | null, authorName: string | null): Promise<ActionResult<PostComment>> => {
            const result = await run(() => postComment(postId, { body, parentId, authorName }));
            if (result.ok) {
                const saved = result.data;
                patch((page, index) => {
                    if (saved.parent_id !== null) return addComment(page, saved);
                    return index === 0 ? addComment(page, saved) : saved.status === "approved" ? withCount(page, 1) : page;
                });
            }
            return result;
        },
        [patch, postId, run],
    );

    const edit = useCallback(
        async (comment: AnyComment, body: string): Promise<ActionResult<PostComment>> => {
            const result = await run(() => editComment(postId, comment.id, body));
            if (result.ok) {
                const saved = result.data;
                const delta = (saved.status === "approved" ? 1 : 0) - (comment.status === "approved" ? 1 : 0);
                patch((page) =>
                    withCount(
                        mapComment(page, comment.id, (old) => ({ ...old, ...saved, replies: undefined })),
                        delta,
                    ),
                );
            }
            return result;
        },
        [patch, postId, run],
    );

    const remove = useCallback(
        async (comment: AnyComment): Promise<ActionResult<null>> => {
            const result = await run(() => deleteComment(postId, comment.id));
            if (result.ok) {
                const weight = publicWeight(comment);
                patch((page) =>
                    withCount(
                        mapComment(page, comment.id, () => null),
                        -weight,
                    ),
                );
            }
            return result;
        },
        [patch, postId, run],
    );

    const storeVote = useCallback(
        (saved: AnyComment) => {
            patch((page) =>
                mapComment(page, saved.id, (old) => ({
                    ...old,
                    likes_count: saved.likes_count,
                    dislikes_count: saved.dislikes_count,
                    my_vote: saved.my_vote,
                })),
            );
        },
        [patch],
    );

    return { create, edit, remove, storeVote, run };
}

/**
 * One comment's like / dislike pair: optimistic numbers at once, one request once the shopper stops
 * tapping for {@link COMMENT_VOTE_SETTLE_MS} (none when they end where they started), the saved
 * counters then written into the cached lists. A failure snaps back and reports a translated error.
 */
export function useCommentVote(postId: number, comment: AnyComment, storeVote: (saved: AnyComment) => void) {
    const run = useActionRunner();
    const [committed, setCommitted] = useState<ReviewVoteState>({
        likes: comment.likes_count,
        dislikes: comment.dislikes_count,
        mine: (comment.my_vote ?? null) as ReviewVote,
    });
    const [pending, setPending] = useState<ReviewVote | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const committedRef = useRef(committed);
    const pendingRef = useRef(pending);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    const persist = useCallback(
        async (desired: ReviewVote) => {
            timer.current = null;
            if (desired === committedRef.current.mine) {
                pendingRef.current = undefined;
                setPending(undefined);
                return;
            }
            const result = await run(() => voteComment(postId, comment.id, desired));
            if (result.ok) {
                const next = {
                    likes: result.data.likes_count,
                    dislikes: result.data.dislikes_count,
                    mine: (result.data.my_vote ?? null) as ReviewVote,
                };
                committedRef.current = next;
                setCommitted(next);
                setError(null);
                storeVote(result.data);
            } else {
                setError(result.error);
            }
            if (pendingRef.current === desired) {
                pendingRef.current = undefined;
                setPending(undefined);
            }
        },
        [comment.id, postId, run, storeVote],
    );

    const press = useCallback(
        (value: 1 | -1) => {
            const current = pendingRef.current === undefined ? committedRef.current.mine : pendingRef.current;
            const desired = pressVote(current, value);
            pendingRef.current = desired;
            setPending(desired);
            setError(null);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void persist(desired), COMMENT_VOTE_SETTLE_MS);
        },
        [persist],
    );

    const shown = pending === undefined ? committed : projectVote(committed, pending);
    return { ...shown, press, error };
}
