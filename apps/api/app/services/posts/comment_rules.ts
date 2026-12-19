import type { HttpContext } from "@adonisjs/core/http";
import { checkPlainText } from "@raayti/composer";

import { PageRuleException } from "#exceptions/domain_exceptions";

/** The longest comment body, in characters (code points). */
export const COMMENT_BODY_MAX = 2000;

/** The shortest comment body worth posting, in characters. */
export const COMMENT_BODY_MIN = 2;

/** The most line breaks a comment may hold. */
export const COMMENT_MAX_NEWLINES = 20;

/** The longest author name a shopper without a profile name may give. */
export const COMMENT_AUTHOR_NAME_MAX = 60;

/** How long after posting a shopper may still edit or delete their own comment, in minutes. */
export const COMMENT_EDIT_WINDOW_MINUTES = 15;

/** Threads per page of the public list. */
export const COMMENTS_PAGE_SIZE = 10;

/** Replies returned under one thread (the newest beyond it are left out of the public list). */
export const COMMENT_REPLIES_CAP = 50;

/** Comments one shopper may have waiting for moderation in the shop at once. */
export const MAX_PENDING_COMMENTS_PER_SHOPPER = 5;

/** The public list's orders: newest threads first, or most liked first. */
export const COMMENT_SORTS = ["newest", "top"] as const;
export type CommentSort = (typeof COMMENT_SORTS)[number];

/** The moderation actions of `POST /admin/post-comments/bulk`. */
export const COMMENT_BULK_ACTIONS = ["approve", "reject", "spam", "delete"] as const;
export type CommentBulkAction = (typeof COMMENT_BULK_ACTIONS)[number];

function message(ctx: HttpContext | null, key: string, fallback: string, data: Record<string, unknown> = {}): string {
    return ctx ? ctx.i18n.t(`messages.posts.comments.${key}`, data, fallback) : fallback;
}

/** 404 `E_COMMENT_NOT_FOUND`: no such comment on this post (or not one this caller may see). */
export function commentNotFound(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_COMMENT_NOT_FOUND", message(ctx, "not_found", "Comment not found."), 404);
}

/** 403 `E_COMMENTS_CLOSED`: the post takes no new comments or replies. */
export function commentsClosed(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_COMMENTS_CLOSED", message(ctx, "closed", "Comments are closed for this post."), 403);
}

/** 403 `E_COMMENT_NOT_OWN`: only the author may change their comment. */
export function commentNotOwn(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_COMMENT_NOT_OWN", message(ctx, "not_own", "You can only change your own comment."), 403);
}

/** 409 `E_COMMENT_EDIT_WINDOW`: the edit / delete window has passed, or a moderator closed the comment. */
export function commentEditWindow(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_COMMENT_EDIT_WINDOW",
        message(ctx, "edit_window", "This comment can no longer be changed.", { minutes: COMMENT_EDIT_WINDOW_MINUTES }),
        409,
        { minutes: COMMENT_EDIT_WINDOW_MINUTES },
    );
}

/** 403 `E_COMMENT_VOTE_OWN`: a shopper never votes on their own comment. */
export function commentVoteOwn(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_COMMENT_VOTE_OWN", message(ctx, "vote_own", "You can't vote on your own comment."), 403);
}

/** 429 `E_COMMENT_PENDING_LIMIT`: too many of the shopper's comments are still waiting for a moderator. */
export function commentPendingLimit(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_COMMENT_PENDING_LIMIT",
        message(ctx, "pending_limit", "Wait until your earlier comments are reviewed.", {
            max: MAX_PENDING_COMMENTS_PER_SHOPPER,
        }),
        429,
        { max: MAX_PENDING_COMMENTS_PER_SHOPPER },
    );
}

/** 422 `E_COMMENT_NOT_SHOP_REPLY`: moderators edit only the shop's own replies, never a shopper's words. */
export function commentNotShopReply(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_COMMENT_NOT_SHOP_REPLY",
        message(ctx, "not_shop_reply", "Only the shop's replies can be edited."),
        422,
        { field: "body" },
    );
}

/** 422 `E_COMMENT_NAME_REQUIRED`: the shopper has no profile name and gave none. */
export function commentNameRequired(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_COMMENT_NAME_REQUIRED",
        message(ctx, "name_required", "Enter the name to show with your comment."),
        422,
        { field: "author_name" },
    );
}

/** 422 `E_COMMENT_TEXT_INVALID`: markup, control characters, too short or too long. */
export function commentTextInvalid(
    ctx: HttpContext | null,
    field: string,
    reason: "text_html" | "text_control_chars" | "text_too_long" | "text_too_short",
): PageRuleException {
    const fallback: Record<typeof reason, string> = {
        text_html: "Write plain text, without code or tags.",
        text_control_chars: "Remove the special characters from the text.",
        text_too_long: "This text is too long.",
        text_too_short: "This text is too short.",
    };
    return new PageRuleException(
        "E_COMMENT_TEXT_INVALID",
        message(ctx, reason, fallback[reason], { max: COMMENT_BODY_MAX }),
        422,
        {
            field,
            reason,
        },
    );
}

/** A comment body as stored: trimmed plain text, at most {@link COMMENT_MAX_NEWLINES} line breaks. */
export function cleanCommentBody(ctx: HttpContext | null, raw: string, field = "body"): string {
    const result = checkPlainText(raw, { maxLength: COMMENT_BODY_MAX, multiline: true, maxNewlines: COMMENT_MAX_NEWLINES });
    if (!result.ok) throw commentTextInvalid(ctx, field, result.code);
    if ([...result.value].length < COMMENT_BODY_MIN) throw commentTextInvalid(ctx, field, "text_too_short");
    return result.value;
}

/** An author name as stored: one trimmed line of plain text. */
export function cleanAuthorName(ctx: HttpContext | null, raw: string): string {
    const result = checkPlainText(raw, { maxLength: COMMENT_AUTHOR_NAME_MAX });
    if (!result.ok) throw commentTextInvalid(ctx, "author_name", result.code);
    if (result.value.length === 0) throw commentNameRequired(ctx);
    return result.value;
}

/** Whether a shopper may still edit / delete a comment posted at `createdAtMs` (pure, unit-tested). */
export function withinEditWindow(createdAtMs: number, nowMs: number): boolean {
    return nowMs - createdAtMs <= COMMENT_EDIT_WINDOW_MINUTES * 60_000;
}
