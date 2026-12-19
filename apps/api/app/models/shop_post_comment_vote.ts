import { ShopPostCommentVoteSchema } from "#database/schema";

/** A customer's like (`1`) / dislike (`-1`) on a blog comment — one per (comment, customer). */
export default class ShopPostCommentVote extends ShopPostCommentVoteSchema {
    static table = "shop_post_comment_votes";
}
