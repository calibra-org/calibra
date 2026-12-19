import type { HttpContext } from "@adonisjs/core/http";
import { POST_ID_PATTERN } from "@raayti/composer/post";

import type ShopPost from "#models/shop_post";
import { requireShopper } from "#services/account/shopper";
import { commentNotFound } from "#services/posts/comment_rules";
import {
    type CommentVoteValue,
    createShopperComment,
    deleteShopperComment,
    editShopperComment,
    findLivePost,
    findPostComment,
    listPostComments,
    voteOnComment,
} from "#services/posts/post_comments";
import { postNotFound } from "#services/posts/post_rules";
import { optionalCustomer } from "#services/shopper_context";
import { toStorefrontComment } from "#transformers/post_comment_transformer";
import {
    commentVoteValidator,
    createCommentValidator,
    editCommentValidator,
    listCommentsValidator,
} from "#validators/posts/post_comment_validator";

/**
 * The comments of a live blog post «دیدگاه‌ها»: the threaded public list (any visitor; never
 * cached, since a signed-in shopper sees their own votes and pending comments), and the shopper's
 * writes: comment, reply, edit and delete their own inside the window, like / dislike. Writes are
 * members only (the routes run `auth`); guests are asked to sign in with the shop's OTP.
 */
export default class StorefrontPostCommentsController {
    /** `GET /api/v1/storefront/posts/{id}/comments?sort=newest|top&page=` */
    async index(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        const post = await this.post(ctx);
        const { sort, page } = await listCommentsValidator.validate(ctx.request.qs());
        const viewer = await optionalCustomer(ctx);
        return listPostComments(post, { sort: sort ?? "newest", page: page ?? 1 }, viewer);
    }

    /** `POST /api/v1/storefront/posts/{id}/comments` — `{ body, parent_id?, author_name? }`. */
    async store(ctx: HttpContext) {
        const post = await this.post(ctx);
        const payload = await ctx.request.validateUsing(createCommentValidator);
        const { customer } = await requireShopper(ctx);
        const comment = await createShopperComment(ctx, post, customer, payload);
        ctx.response.status(201);
        return { data: toStorefrontComment(comment, { customerId: Number(customer.id), myVote: null, nowMs: Date.now() }) };
    }

    /** `PATCH /api/v1/storefront/posts/{id}/comments/{commentId}` — the author's edit, inside the window. */
    async update(ctx: HttpContext) {
        const post = await this.post(ctx);
        const { body } = await ctx.request.validateUsing(editCommentValidator);
        const { customer } = await requireShopper(ctx);
        const comment = await findPostComment(ctx, post, this.commentId(ctx));
        const saved = await editShopperComment(ctx, post, comment, customer, body);
        return { data: toStorefrontComment(saved, { customerId: Number(customer.id), myVote: null, nowMs: Date.now() }) };
    }

    /** `DELETE /api/v1/storefront/posts/{id}/comments/{commentId}` — the author's delete, inside the window. */
    async destroy(ctx: HttpContext) {
        const post = await this.post(ctx);
        const { customer } = await requireShopper(ctx);
        const comment = await findPostComment(ctx, post, this.commentId(ctx));
        await deleteShopperComment(ctx, post, comment, customer);
        return ctx.response.status(204);
    }

    /** `PUT /api/v1/storefront/posts/{id}/comments/{commentId}/vote` — `{ value: 1 | -1 }`; the same vote is a no-op. */
    async vote(ctx: HttpContext) {
        const { value } = await ctx.request.validateUsing(commentVoteValidator);
        return this.applyVote(ctx, value as CommentVoteValue);
    }

    /** `DELETE /api/v1/storefront/posts/{id}/comments/{commentId}/vote` — take the vote back (none: no-op). */
    async unvote(ctx: HttpContext) {
        return this.applyVote(ctx, null);
    }

    private async applyVote(ctx: HttpContext, value: CommentVoteValue | null) {
        const post = await this.post(ctx);
        const { customer } = await requireShopper(ctx);
        const { comment, myVote } = await voteOnComment(ctx, post, this.commentId(ctx), customer, value);
        return { data: toStorefrontComment(comment, { customerId: Number(customer.id), myVote, nowMs: Date.now() }) };
    }

    /** The live post of the path, or 404 `E_POST_NOT_FOUND`. */
    private async post(ctx: HttpContext): Promise<ShopPost> {
        const raw = String(ctx.params.id ?? "");
        const post = POST_ID_PATTERN.test(raw) ? await findLivePost(Number(raw)) : null;
        if (!post) throw postNotFound(ctx);
        return post;
    }

    private commentId(ctx: HttpContext): number {
        const raw = String(ctx.params.commentId ?? "");
        if (!POST_ID_PATTERN.test(raw)) throw commentNotFound(ctx);
        return Number(raw);
    }
}
