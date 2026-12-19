"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=posts.comment~<id>`: one blog comment with its whole thread, its post, moderation and the
 * shop's reply. Page-scoped: the comments page mounts the host and ships the `PostComments` messages.
 */
export const postCommentSheet = defineSheet({
    id: "posts.comment",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./comment-sheet"),
    exportName: "PostCommentSheet",
    shell: { width: "34rem", withCloseButton: false },
});
