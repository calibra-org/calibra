"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/** The timeline layer's handle (`posts.versions~all`); a version's layer is its id. */
const ALL = "all";

/**
 * `?sheets=posts.versions~all`: the post's published versions, newest first. A version opens in
 * the same layer (one layer per sheet id; Back returns to the timeline) as
 * `posts.versions~<versionId>`: its block diff and «بازگردانی این نسخه». Page-scoped:
 * the editor mounts the host with the post id and the restore action (it has to flush autosave
 * and reload the body), and ships the `PostEditor` messages.
 */
export const postVersionsSheet = defineSheet({
    id: "posts.versions",
    params: sheetParams.custom<{ versionId: number | null }>({
        parse: (entity) => {
            if (entity === ALL) return { versionId: null };
            if (!/^[1-9]\d{0,17}$/.test(entity)) return null;
            const id = Number(entity);
            return Number.isSafeInteger(id) ? { versionId: id } : null;
        },
        serialize: ({ versionId }) => (versionId === null ? ALL : String(versionId)),
        example: { versionId: 1 },
    }),
    scope: "page",
    load: () => import("./versions-sheet"),
    exportName: "PostVersionsSheet",
    shell: { width: "40rem" },
});
