"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/**
 * `?sheets=posts.tag~<id>`: a post tag's name and address, with «ادغام با…» when the new name is
 * another tag's (blog spec §5.5). Page-scoped: the tags page mounts the host and ships the
 * `PostTags` messages.
 */
export const postTagSheet = defineSheet({
    id: "posts.tag",
    params: sheetParams.id(),
    scope: "page",
    load: () => import("./tag-sheet"),
    exportName: "PostTagSheet",
    shell: { width: "28rem", withCloseButton: false },
});
