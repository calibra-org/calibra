import vine from "@vinejs/vine";

import { POST_COMMENT_STATUSES } from "#models/shop_post_comment";
import { COMMENT_AUTHOR_NAME_MAX, COMMENT_BODY_MAX, COMMENT_BULK_ACTIONS, COMMENT_SORTS } from "#services/posts/comment_rules";
import { adminPostCommentsView } from "#table_views/admin/post_comments";

/**
 * Request shapes of the blog comment routes. Lengths are a coarse first gate (the raw text may
 * shrink once cleaned); the text rules (plain text, line breaks, the real length) run in
 * `comment_rules` and answer `E_COMMENT_TEXT_INVALID` with the field.
 */

const id = () => vine.number().withoutDecimals().min(1);

/** A raw body: generous enough for spaces the cleaner collapses, never unbounded. */
const rawBody = () => vine.string().maxLength(COMMENT_BODY_MAX * 2);

/** `GET /storefront/posts/{id}/comments`. */
export const listCommentsValidator = vine.compile(
    vine.object({
        sort: vine.enum(COMMENT_SORTS).optional(),
        page: vine.number().withoutDecimals().min(1).max(10_000).optional(),
    }),
);

/** `POST /storefront/posts/{id}/comments` (`StorefrontPostCommentCreate`). */
export const createCommentValidator = vine.compile(
    vine.object({
        body: rawBody(),
        parent_id: id().optional(),
        author_name: vine
            .string()
            .maxLength(COMMENT_AUTHOR_NAME_MAX * 2)
            .optional(),
    }),
);

/** `PATCH /storefront/posts/{id}/comments/{commentId}`. */
export const editCommentValidator = vine.compile(vine.object({ body: rawBody() }));

/** `PUT /storefront/posts/{id}/comments/{commentId}/vote`. */
export const commentVoteValidator = vine.compile(vine.object({ value: vine.enum([1, -1] as const) }));

/** `GET /admin/post-comments` (+ `/counts`): TableView grammar plus the folded search. */
export const adminPostCommentsListValidator = adminPostCommentsView.compileStrict({
    extras: { q: vine.string().trim().maxLength(120).optional() },
});

/** `PATCH /admin/post-comments/{id}` (`AdminPostCommentUpdate`): moderation, or a shop reply's text. */
export const updateCommentValidator = vine.compile(
    vine.object({
        status: vine.enum(POST_COMMENT_STATUSES).optional(),
        body: rawBody().optional(),
    }),
);

/** `POST /admin/post-comments/{id}/reply`. */
export const replyCommentValidator = vine.compile(vine.object({ body: rawBody() }));

/** `POST /admin/post-comments/bulk` (`AdminPostCommentBulk`). */
export const commentBulkValidator = vine.compile(
    vine.object({
        action: vine.enum(COMMENT_BULK_ACTIONS),
        ids: vine.array(id()).minLength(1).maxLength(100).distinct(),
    }),
);
