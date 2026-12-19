import type { StorefrontSchemas } from "@raayti/sdk";

import { formatDate } from "#/lib/format";

type Schemas = StorefrontSchemas["schemas"];

/** A blog comment as the storefront reads it (a thread carries its `replies`). */
export type PostComment = Schemas["StorefrontPostComment"];
/** A reply under a thread. */
export type PostCommentReply = Schemas["StorefrontPostCommentReply"];
/** One page of a post's threads, as `GET /api/posts/{id}/comments` answers it. */
export type PostCommentPage = Schemas["StorefrontPostCommentList"];
/** The thread orders the list offers: newest first, or most liked first. */
export type CommentSort = PostCommentPage["meta"]["sort"];
/** A comment or a reply: what a vote, an edit or a delete applies to. */
export type AnyComment = PostComment | PostCommentReply;

/** The API's limits on a comment's text (`comment_rules.ts`), checked before a round trip. */
export const COMMENT_BODY_MAX = 2000;
export const COMMENT_BODY_MIN = 2;
/** The counter turns to a warning this close to the limit. */
export const COMMENT_COUNTER_WARN = 200;

/** The anchor the comments section sits on (the meta line's count links to it). */
export const COMMENTS_ANCHOR = "comments";

export const COMMENT_SORTS: readonly CommentSort[] = ["newest", "top"];

/** `?sort=` of a client read: a known value or the default. */
export function commentSort(raw: string | null | undefined): CommentSort {
    return raw === "top" ? "top" : "newest";
}

/** Whether a draft can be sent: within the limits once trimmed. */
export function commentTextState(text: string): { length: number; ok: boolean; over: boolean } {
    const length = [...text.trim()].length;
    return { length, ok: length >= COMMENT_BODY_MIN && length <= COMMENT_BODY_MAX, over: length > COMMENT_BODY_MAX };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A comment's date as people say it: «همین الان», «۵ دقیقه پیش», «۳ روز پیش» up to four weeks, then
 * the calendar date (Solar Hijri in Persian). A date in the future (a skewed clock) reads as now.
 */
export function commentDate(iso: string, now: number, locale: string): string {
    const at = new Date(iso).getTime();
    if (Number.isNaN(at)) return "";
    const ago = Math.max(0, now - at);
    if (ago >= 28 * DAY) return formatDate(iso, locale);
    const format = new Intl.RelativeTimeFormat(locale === "fa" ? "fa-IR" : "en-GB", { numeric: "auto" });
    if (ago < MINUTE) return format.format(0, "second");
    if (ago < HOUR) return format.format(-Math.floor(ago / MINUTE), "minute");
    if (ago < DAY) return format.format(-Math.floor(ago / HOUR), "hour");
    if (ago < 7 * DAY) return format.format(-Math.floor(ago / DAY), "day");
    return format.format(-Math.floor(ago / (7 * DAY)), "week");
}

/** The first letter of a name for the round avatar (a grapheme, so a ZWJ emoji or «آ» stays whole). */
export function commentInitial(name: string | null): string {
    const trimmed = (name ?? "").trim();
    if (!trimmed) return "؟";
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return segmenter.segment(trimmed)[Symbol.iterator]().next().value?.segment ?? "؟";
}

/** Applies `change` to the comment `id` wherever it sits (a thread, a reply, the viewer's pending list). */
export function mapComment(
    page: PostCommentPage,
    id: number,
    change: (comment: AnyComment) => AnyComment | null,
): PostCommentPage {
    const replies = (list: PostCommentReply[] | undefined) =>
        list?.flatMap((reply) => {
            if (reply.id !== id) return [reply];
            const next = change(reply);
            return next ? [next as PostCommentReply] : [];
        });
    const threads = (list: PostComment[]) =>
        list.flatMap((thread) => {
            if (thread.id === id) {
                const next = change(thread);
                return next ? [{ ...(next as PostComment), replies: thread.replies }] : [];
            }
            return thread.replies?.some((reply) => reply.id === id)
                ? [{ ...thread, replies: replies(thread.replies) }]
                : [thread];
        });
    return { ...page, data: threads(page.data), pending: threads(page.pending) };
}

/** The first page after the viewer posted `comment`: a thread at the top, a reply under its thread. */
export function addComment(page: PostCommentPage, comment: PostComment): PostCommentPage {
    if (comment.parent_id === null) {
        const placed =
            comment.status === "pending"
                ? { ...page, pending: [comment, ...page.pending] }
                : { ...page, data: [comment, ...page.data] };
        return comment.status === "approved" ? withCount(placed, 1) : placed;
    }
    const reply = { ...comment } as PostCommentReply & { replies?: unknown };
    delete reply.replies;
    const under = (list: PostComment[]) =>
        list.map((thread) =>
            thread.id === comment.parent_id ? { ...thread, replies: [...(thread.replies ?? []), reply] } : thread,
        );
    const placed = { ...page, data: under(page.data), pending: under(page.pending) };
    return comment.status === "approved" ? withCount(placed, 1) : placed;
}

/** The page with its public count moved by `delta` (never below zero). */
export function withCount(page: PostCommentPage, delta: number): PostCommentPage {
    return { ...page, meta: { ...page.meta, comment_count: Math.max(0, page.meta.comment_count + delta) } };
}

/** How many public comments deleting `comment` takes away: itself when approved, plus a thread's approved replies. */
export function publicWeight(comment: AnyComment): number {
    if (comment.status !== "approved") return 0;
    const replies = "replies" in comment ? (comment.replies ?? []) : [];
    return 1 + replies.filter((reply) => reply.status === "approved").length;
}
