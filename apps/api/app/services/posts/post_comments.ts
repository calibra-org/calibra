import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import type Customer from "#models/customer";
import ShopPost from "#models/shop_post";
import ShopPostComment, { type PostCommentStatus } from "#models/shop_post_comment";
import ShopPostCommentVote from "#models/shop_post_comment_vote";
import type User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import {
    cleanAuthorName,
    cleanCommentBody,
    commentEditWindow,
    commentNameRequired,
    commentNotFound,
    commentNotOwn,
    commentPendingLimit,
    commentsClosed,
    commentVoteOwn,
    COMMENT_REPLIES_CAP,
    COMMENTS_PAGE_SIZE,
    type CommentSort,
    MAX_PENDING_COMMENTS_PER_SHOPPER,
    withinEditWindow,
} from "#services/posts/comment_rules";
import { readCommentModeration } from "#services/posts/comment_settings";
import { authorNames } from "#services/posts/post_service";
import { currentTenantId, currentTrx, withTenantTransaction } from "#services/tenant_context";
import {
    type StorefrontComment,
    type StorefrontCommentViewer,
    toStorefrontComment,
} from "#transformers/post_comment_transformer";

/** `1` = like, `-1` = dislike. */
export type CommentVoteValue = 1 | -1;

const tenant = () => String(currentTenantId());

/** Narrows a stored vote value to {@link CommentVoteValue} (anything else reads as no vote). */
function asVote(value: unknown): CommentVoteValue | null {
    const n = Number(value);
    if (n === 1) return 1;
    if (n === -1) return -1;
    return null;
}

/** A post shoppers can open (visible, published once, not trashed), or `null`. */
export async function findLivePost(id: number): Promise<ShopPost | null> {
    return ShopPost.query()
        .where("id", id)
        .where("tenant_id", tenant())
        .where("visible", true)
        .whereNotNull("published_version_id")
        .whereNull("deleted_at")
        .first();
}

/**
 * Recomputes `shop_posts.comments_count` (approved comments whose thread root is approved too) for
 * `postIds` and returns the ids whose count moved. One grouped read, one update per moved post.
 */
export async function recountPostComments(postIds: ReadonlyArray<number>): Promise<number[]> {
    const ids = [...new Set(postIds)];
    if (ids.length === 0) return [];
    const trx = currentTrx();
    const counted = (await trx
        .from("shop_post_comments as c")
        .leftJoin("shop_post_comments as r", (join) => {
            join.on("r.id", "=", "c.parent_id").andOn("r.tenant_id", "=", "c.tenant_id");
        })
        .where("c.tenant_id", tenant())
        .whereIn("c.post_id", ids)
        .where("c.status", "approved")
        .where((scope) => scope.whereNull("c.parent_id").orWhere("r.status", "approved"))
        .groupBy("c.post_id")
        .select("c.post_id")
        .count("* as total")) as Array<{ post_id: number | string; total: number | string }>;
    const next = new Map(counted.map((row) => [Number(row.post_id), Number(row.total)]));
    const current = (await trx
        .from("shop_posts")
        .where("tenant_id", tenant())
        .whereIn("id", ids)
        .select("id", "comments_count")) as Array<{ id: number | string; comments_count: number }>;
    const moved: number[] = [];
    for (const row of current) {
        const id = Number(row.id);
        const total = next.get(id) ?? 0;
        if (Number(row.comments_count) === total) continue;
        await trx.from("shop_posts").where("tenant_id", tenant()).where("id", id).update({ comments_count: total });
        moved.push(id);
    }
    return moved;
}

/** Recounts and, when a public count moved, busts the posts' cached payloads and lists. */
export async function syncCommentCounts(postIds: ReadonlyArray<number>): Promise<void> {
    const moved = await recountPostComments(postIds);
    if (moved.length > 0) await CacheInvalidation.postCommentsChanged(currentTenantId(), moved);
}

/** The given customer's vote on each of `commentIds` (absent: no vote). One query for a whole page. */
export async function commentVotesBy(customerId: number, commentIds: number[]): Promise<Map<number, CommentVoteValue>> {
    const result = new Map<number, CommentVoteValue>();
    if (commentIds.length === 0) return result;
    const rows = await ShopPostCommentVote.query().where("customer_id", customerId).whereIn("comment_id", commentIds);
    for (const row of rows) {
        const value = asVote(row.value);
        if (value !== null) result.set(Number(row.commentId), value);
    }
    return result;
}

/** How a vote change moves the two counters: `next` minus `current`, per side (pure). */
export function commentVoteDelta(
    current: CommentVoteValue | null,
    next: CommentVoteValue | null,
): { likes: number; dislikes: number } {
    const side = (value: CommentVoteValue | null, wanted: CommentVoteValue) => (value === wanted ? 1 : 0);
    return { likes: side(next, 1) - side(current, 1), dislikes: side(next, -1) - side(current, -1) };
}

/**
 * Sets, switches or clears (`null`) a customer's vote on a comment and moves the comment's counters
 * by the same delta, under a row lock on the comment (a double tap serializes). Asking for the vote
 * the customer already has writes nothing. A vote never touches the comment's `updated_at`.
 */
export async function castCommentVote(
    commentId: number,
    customerId: number,
    next: CommentVoteValue | null,
): Promise<{ comment: ShopPostComment; myVote: CommentVoteValue | null }> {
    return withTenantTransaction(async (trx) => {
        const comment = await ShopPostComment.query({ client: trx }).where("id", commentId).forUpdate().firstOrFail();
        const existing = await ShopPostCommentVote.query({ client: trx })
            .where("comment_id", commentId)
            .where("customer_id", customerId)
            .first();
        const current = existing ? asVote(existing.value) : null;
        if (current === next) return { comment, myVote: current };
        if (next === null) await existing!.useTransaction(trx).delete();
        else if (existing) {
            existing.value = next;
            await existing.useTransaction(trx).save();
        } else {
            await ShopPostCommentVote.create({ commentId, customerId, value: next }, { client: trx });
        }
        const delta = commentVoteDelta(current, next);
        await trx
            .from("shop_post_comments")
            .where("id", commentId)
            .update({
                likes_count: trx.raw("likes_count + ?", [delta.likes]),
                dislikes_count: trx.raw("dislikes_count + ?", [delta.dislikes]),
            });
        comment.likesCount += delta.likes;
        comment.dislikesCount += delta.dislikes;
        return { comment, myVote: next };
    });
}

/** The public list query of `GET /storefront/posts/:id/comments`. */
export interface CommentListQuery {
    sort: CommentSort;
    page: number;
}

export interface StorefrontCommentList {
    data: StorefrontComment[];
    /** The viewer's own top-level comments still waiting for a moderator (page 1 only; guests: empty). */
    pending: StorefrontComment[];
    meta: {
        page: number;
        per_page: number;
        /** Threads (approved top-level comments). */
        total: number;
        last_page: number;
        /** The post's public comment count (threads and their approved replies). */
        comment_count: number;
        comments_enabled: boolean;
        sort: CommentSort;
    };
}

function threadOrder(query: ReturnType<typeof ShopPostComment.query>, sort: CommentSort): void {
    if (sort === "top") query.orderBy("likes_count", "desc").orderBy("dislikes_count", "asc");
    query.orderBy("created_at", "desc").orderBy("id", "desc");
}

/**
 * One page of a live post's threads for `viewer`: approved top-level comments with their approved
 * replies (oldest first, at most {@link COMMENT_REPLIES_CAP}), plus the viewer's own pending replies
 * under them and, on page 1, the viewer's own pending top-level comments. Each comment carries the
 * viewer's vote and whether they may still edit it. Never cached: it is personal.
 */
export async function listPostComments(
    post: ShopPost,
    query: CommentListQuery,
    viewer: Customer | null,
): Promise<StorefrontCommentList> {
    const postId = Number(post.id);
    const viewerId = viewer ? Number(viewer.id) : null;
    const base = () => ShopPostComment.query().where("tenant_id", tenant()).where("post_id", postId);
    const counted = await base().whereNull("parent_id").where("status", "approved").count("* as total").first();
    const total = Number(counted?.$extras.total ?? 0);
    const lastPage = Math.max(1, Math.ceil(total / COMMENTS_PAGE_SIZE));
    const threadQuery = base().whereNull("parent_id").where("status", "approved");
    threadOrder(threadQuery, query.sort);
    const threads = await threadQuery.limit(COMMENTS_PAGE_SIZE).offset((query.page - 1) * COMMENTS_PAGE_SIZE);
    const threadIds = threads.map((row) => Number(row.id));
    const replies =
        threadIds.length === 0
            ? []
            : await base()
                  .whereIn("parent_id", threadIds)
                  .where((scope) => {
                      scope.where("status", "approved");
                      if (viewerId !== null)
                          scope.orWhere((own) => own.where("status", "pending").where("customer_id", viewerId));
                  })
                  .orderBy("created_at", "asc")
                  .orderBy("id", "asc");
    const pending =
        viewerId !== null && query.page === 1
            ? await base()
                  .whereNull("parent_id")
                  .where("status", "pending")
                  .where("customer_id", viewerId)
                  .orderBy("created_at", "desc")
                  .limit(MAX_PENDING_COMMENTS_PER_SHOPPER)
            : [];
    const all = [...threads, ...replies, ...pending];
    const votes =
        viewerId === null
            ? new Map<number, CommentVoteValue>()
            : await commentVotesBy(
                  viewerId,
                  all.map((row) => Number(row.id)),
              );
    const now = Date.now();
    const view = (row: ShopPostComment): StorefrontCommentViewer => ({
        customerId: viewerId,
        myVote: votes.get(Number(row.id)) ?? null,
        nowMs: now,
    });
    const byThread = new Map<number, ShopPostComment[]>();
    for (const reply of replies) {
        const list = byThread.get(Number(reply.parentId)) ?? [];
        if (list.length < COMMENT_REPLIES_CAP) list.push(reply);
        byThread.set(Number(reply.parentId), list);
    }
    return {
        data: threads.map((row) => ({
            ...toStorefrontComment(row, view(row)),
            replies: (byThread.get(Number(row.id)) ?? []).map((reply) => toStorefrontComment(reply, view(reply))),
        })),
        pending: pending.map((row) => ({ ...toStorefrontComment(row, view(row)), replies: [] })),
        meta: {
            page: query.page,
            per_page: COMMENTS_PAGE_SIZE,
            total,
            last_page: lastPage,
            comment_count: post.commentsCount,
            comments_enabled: post.commentsEnabled,
            sort: query.sort,
        },
    };
}

/** The shopper's display name for a comment: the profile name, else `null`. */
export function profileName(customer: Customer): string | null {
    const name = [customer.firstName, customer.lastName]
        .map((part) => (part ?? "").trim())
        .filter(Boolean)
        .join(" ")
        .trim();
    return name.length > 0 ? name : null;
}

export interface CreateCommentInput {
    body: string;
    parent_id?: number;
    author_name?: string;
}

/**
 * A comment of `post` by name, or a 404 (`approvedOnly`: only a visible one — a thread to reply
 * under, a comment to vote on).
 */
export async function findPostComment(
    ctx: HttpContext | null,
    post: ShopPost,
    commentId: number,
    approvedOnly = false,
): Promise<ShopPostComment> {
    const query = ShopPostComment.query().where("tenant_id", tenant()).where("post_id", Number(post.id)).where("id", commentId);
    if (approvedOnly) query.where("status", "approved");
    const comment = await query.first();
    if (!comment) throw commentNotFound(ctx);
    return comment;
}

/**
 * A shopper's new comment or reply. The post must take comments; a reply goes under the THREAD of
 * the comment it answers (one reply level: replying to a reply lands under its root), and both must
 * be approved. The shop's moderation mode decides `pending` (hold) or `approved` (publish); in hold
 * mode a shopper may have at most {@link MAX_PENDING_COMMENTS_PER_SHOPPER} waiting.
 */
export async function createShopperComment(
    ctx: HttpContext,
    post: ShopPost,
    customer: Customer,
    input: CreateCommentInput,
): Promise<ShopPostComment> {
    if (!post.commentsEnabled) throw commentsClosed(ctx);
    const body = cleanCommentBody(ctx, input.body);
    const name = profileName(customer) ?? (input.author_name === undefined ? null : cleanAuthorName(ctx, input.author_name));
    if (name === null) throw commentNameRequired(ctx);
    let parentId: number | null = null;
    if (input.parent_id !== undefined) {
        const parent = await findPostComment(ctx, post, input.parent_id, true);
        const root = parent.parentId === null ? parent : await findPostComment(ctx, post, Number(parent.parentId), true);
        parentId = Number(root.id);
    }
    const mode = await readCommentModeration();
    if (mode === "hold") {
        const waiting = await ShopPostComment.query()
            .where("tenant_id", tenant())
            .where("customer_id", Number(customer.id))
            .where("status", "pending")
            .count("* as total")
            .first();
        if (Number(waiting?.$extras.total ?? 0) >= MAX_PENDING_COMMENTS_PER_SHOPPER) throw commentPendingLimit(ctx);
    }
    const comment = await ShopPostComment.create({
        postId: Number(post.id),
        parentId,
        customerId: Number(customer.id),
        authorUserId: null,
        authorName: name,
        isShopReply: false,
        body,
        status: mode === "publish" ? "approved" : "pending",
        likesCount: 0,
        dislikesCount: 0,
    });
    if (comment.status === "approved") await syncCommentCounts([Number(post.id)]);
    return comment;
}

/** The shopper's own comment, still inside the edit window and not closed by a moderator. */
function assertOwnEditable(ctx: HttpContext, comment: ShopPostComment, customer: Customer): void {
    if (comment.customerId === null || Number(comment.customerId) !== Number(customer.id)) throw commentNotOwn(ctx);
    const open = comment.status === "pending" || comment.status === "approved";
    if (!open || !withinEditWindow(comment.createdAt.toMillis(), Date.now())) throw commentEditWindow(ctx);
}

/**
 * Edits the shopper's own comment inside the window. The same text is a no-op. In hold mode an
 * approved comment goes back to the moderators (`pending`), so an edit can never slip past them.
 */
export async function editShopperComment(
    ctx: HttpContext,
    post: ShopPost,
    comment: ShopPostComment,
    customer: Customer,
    rawBody: string,
): Promise<ShopPostComment> {
    assertOwnEditable(ctx, comment, customer);
    if (!post.commentsEnabled) throw commentsClosed(ctx);
    const body = cleanCommentBody(ctx, rawBody);
    if (body === comment.body) return comment;
    const wasApproved = comment.status === "approved";
    comment.body = body;
    comment.editedAt = DateTime.utc();
    if (wasApproved && (await readCommentModeration()) === "hold") comment.status = "pending";
    await comment.save();
    if (wasApproved && comment.status !== "approved") await syncCommentCounts([Number(post.id)]);
    return comment;
}

/** Deletes the shopper's own comment inside the window (its replies go with it). */
export async function deleteShopperComment(
    ctx: HttpContext,
    post: ShopPost,
    comment: ShopPostComment,
    customer: Customer,
): Promise<void> {
    assertOwnEditable(ctx, comment, customer);
    await comment.delete();
    await syncCommentCounts([Number(post.id)]);
}

/** A vote on a visible comment that is not the voter's own. */
export async function voteOnComment(
    ctx: HttpContext,
    post: ShopPost,
    commentId: number,
    customer: Customer,
    value: CommentVoteValue | null,
): Promise<{ comment: ShopPostComment; myVote: CommentVoteValue | null }> {
    const comment = await findPostComment(ctx, post, commentId, true);
    if (comment.customerId !== null && Number(comment.customerId) === Number(customer.id)) throw commentVoteOwn(ctx);
    return castCommentVote(Number(comment.id), Number(customer.id), value);
}

/** Audit rows of the comment moderation (`entity_kind: shop_post_comment`). */
export async function auditComment(
    ctx: HttpContext,
    action: string,
    commentId: number | bigint,
    payload: Record<string, unknown> = {},
): Promise<void> {
    await recordAudit({ ctx, action, entityKind: "shop_post_comment", entityId: commentId, payload });
}

/** Moves a comment to `status`. The same status is a no-op (no write, no audit). Returns whether it moved. */
export async function moderateComment(ctx: HttpContext, comment: ShopPostComment, status: PostCommentStatus): Promise<boolean> {
    const from = comment.status;
    if (from === status) return false;
    comment.status = status;
    await comment.save();
    await auditComment(ctx, "post_comments.status.update", comment.id, { from, to: status, post_id: Number(comment.postId) });
    await syncCommentCounts([Number(comment.postId)]);
    return true;
}

/** Deletes a comment (and its replies) for good. */
export async function destroyComment(ctx: HttpContext, comment: ShopPostComment): Promise<void> {
    const id = Number(comment.id);
    const postId = Number(comment.postId);
    await comment.delete();
    await auditComment(ctx, "post_comments.delete", id, { post_id: postId });
    await syncCommentCounts([postId]);
}

/**
 * The shop's public reply under `comment`'s thread (one reply level), written by `user` and
 * published at once with the shop badge. Replying under a comment that still waits approves its
 * thread root first: a reply under a hidden comment would be invisible.
 */
export async function replyAsShop(
    ctx: HttpContext,
    comment: ShopPostComment,
    user: User,
    rawBody: string,
): Promise<ShopPostComment> {
    const body = cleanCommentBody(ctx, rawBody);
    const root =
        comment.parentId === null ? comment : await ShopPostComment.query().where("id", Number(comment.parentId)).firstOrFail();
    if (root.status === "pending") await moderateComment(ctx, root, "approved");
    const actorId = Number(user.id);
    const name = (await authorNames([actorId])).get(actorId) || "—";
    const reply = await ShopPostComment.create({
        postId: Number(root.postId),
        parentId: Number(root.id),
        customerId: null,
        authorUserId: actorId,
        authorName: name,
        isShopReply: true,
        body,
        status: "approved",
        likesCount: 0,
        dislikesCount: 0,
    });
    await auditComment(ctx, "post_comments.reply", reply.id, { post_id: Number(root.postId), parent_id: Number(root.id) });
    await syncCommentCounts([Number(root.postId)]);
    return reply;
}

/** Edits the text of a shop reply. The same text is a no-op. Returns whether it changed. */
export async function editShopReply(ctx: HttpContext, comment: ShopPostComment, rawBody: string): Promise<boolean> {
    const body = cleanCommentBody(ctx, rawBody);
    if (body === comment.body) return false;
    comment.body = body;
    comment.editedAt = DateTime.utc();
    await comment.save();
    await auditComment(ctx, "post_comments.reply.update", comment.id, { post_id: Number(comment.postId) });
    return true;
}
