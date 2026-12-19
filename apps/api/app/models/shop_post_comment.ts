import { belongsTo, hasMany } from "@adonisjs/lucid/orm";
import type { BelongsTo, HasMany } from "@adonisjs/lucid/types/relations";

import { ShopPostCommentSchema } from "#database/schema";
import Customer from "#models/customer";
import ShopPost from "#models/shop_post";

/** The moderation states of a blog comment. */
export const POST_COMMENT_STATUSES = ["pending", "approved", "rejected", "spam"] as const;
export type PostCommentStatus = (typeof POST_COMMENT_STATUSES)[number];

/**
 * A blog comment «دیدگاه» or a reply under one (`parentId` names its thread root: one reply
 * level). A shopper's comment has `customerId`; the shop's reply has `authorUserId` and
 * `isShopReply`. `likesCount` / `dislikesCount` mirror `shop_post_comment_votes`.
 */
export default class ShopPostComment extends ShopPostCommentSchema {
    static table = "shop_post_comments";

    @belongsTo(() => ShopPost, { foreignKey: "postId" })
    declare post: BelongsTo<typeof ShopPost>;

    @belongsTo(() => ShopPostComment, { foreignKey: "parentId" })
    declare parent: BelongsTo<typeof ShopPostComment>;

    @hasMany(() => ShopPostComment, { foreignKey: "parentId" })
    declare replies: HasMany<typeof ShopPostComment>;

    @belongsTo(() => Customer, { foreignKey: "customerId" })
    declare customer: BelongsTo<typeof Customer>;
}
