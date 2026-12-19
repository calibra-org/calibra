import type ShopPostComment from "#models/shop_post_comment";
import { withinEditWindow } from "#services/posts/comment_rules";

/**
 * Blog comment payloads. Plain functions like `posts_transformer`: the storefront shape carries the
 * viewer's own vote and rights, the admin shape the moderation fields.
 */

const iso = (value: { toUTC(): { toISO(): string | null } } | null | undefined): string | null =>
    value ? value.toUTC().toISO() : null;

/** Who reads a storefront comment: their customer id (guests `null`), their vote on it, the clock. */
export interface StorefrontCommentViewer {
    customerId: number | null;
    myVote: 1 | -1 | null;
    nowMs: number;
}

/** `StorefrontPostComment`. */
export interface StorefrontComment {
    id: number;
    parent_id: number | null;
    /** The shopper's name; `null` on the shop's reply (the storefront names the shop). */
    author_name: string | null;
    is_shop_reply: boolean;
    body: string;
    /** `approved`, or `pending` on the viewer's own comment that waits for a moderator. */
    status: "approved" | "pending";
    likes_count: number;
    dislikes_count: number;
    my_vote: 1 | -1 | null;
    mine: boolean;
    /** The viewer may still edit or delete it (their own, inside the edit window). */
    can_edit: boolean;
    edited: boolean;
    created_at: string;
    replies?: StorefrontComment[];
}

/** A comment as a shopper reads it. Only approved comments and the viewer's own pending ones get here. */
export function toStorefrontComment(comment: ShopPostComment, viewer: StorefrontCommentViewer): StorefrontComment {
    const mine = viewer.customerId !== null && comment.customerId !== null && Number(comment.customerId) === viewer.customerId;
    return {
        id: Number(comment.id),
        parent_id: comment.parentId === null ? null : Number(comment.parentId),
        author_name: comment.isShopReply ? null : comment.authorName,
        is_shop_reply: comment.isShopReply,
        body: comment.body,
        status: comment.status === "pending" ? "pending" : "approved",
        likes_count: comment.likesCount,
        dislikes_count: comment.dislikesCount,
        my_vote: viewer.myVote,
        mine,
        can_edit: mine && withinEditWindow(comment.createdAt.toMillis(), viewer.nowMs),
        edited: comment.editedAt !== null,
        created_at: iso(comment.createdAt)!,
    };
}

/** The post a moderated comment belongs to, as the admin list and sheet name it. */
export interface AdminCommentPost {
    id: number;
    title: string;
    slug: string;
    url_path: string;
    comments_enabled: boolean;
}

/** `AdminPostComment`. */
export function toAdminComment(
    comment: ShopPostComment,
    extra: { post: AdminCommentPost | null; replyCount: number; parentExcerpt: string | null },
) {
    return {
        id: Number(comment.id),
        post_id: Number(comment.postId),
        post: extra.post,
        parent_id: comment.parentId === null ? null : Number(comment.parentId),
        parent_excerpt: extra.parentExcerpt,
        customer_id: comment.customerId === null ? null : Number(comment.customerId),
        author_user_id: comment.authorUserId === null ? null : Number(comment.authorUserId),
        author_name: comment.authorName,
        is_shop_reply: comment.isShopReply,
        body: comment.body,
        status: comment.status,
        likes_count: comment.likesCount,
        dislikes_count: comment.dislikesCount,
        reply_count: extra.replyCount,
        edited_at: iso(comment.editedAt),
        created_at: iso(comment.createdAt)!,
        updated_at: iso(comment.updatedAt)!,
    };
}

export type AdminComment = ReturnType<typeof toAdminComment>;
