import SettingsService from "#services/settings_service";

/** Settings storage group for the shop blog (`comments_moderation`). */
export const BLOG_SETTINGS_GROUP = "blog";

/**
 * How a shopper's new comment lands: `hold` waits for a moderator (the default, the same as product
 * reviews), `publish` shows it at once. Moderators can still hide a published comment.
 */
export const COMMENT_MODERATION_MODES = ["hold", "publish"] as const;
export type CommentModerationMode = (typeof COMMENT_MODERATION_MODES)[number];

export const BLOG_SETTINGS_DEFAULTS = { commentsModeration: "hold" as CommentModerationMode } as const;

/** The active shop's comment moderation mode, falling back to {@link BLOG_SETTINGS_DEFAULTS}. */
export async function readCommentModeration(): Promise<CommentModerationMode> {
    const values = await new SettingsService().all(BLOG_SETTINGS_GROUP);
    const raw = values.comments_moderation;
    return (COMMENT_MODERATION_MODES as readonly unknown[]).includes(raw)
        ? (raw as CommentModerationMode)
        : BLOG_SETTINGS_DEFAULTS.commentsModeration;
}
