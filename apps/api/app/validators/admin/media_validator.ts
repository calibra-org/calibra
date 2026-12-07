import vine from "@vinejs/vine";

/**
 * PATCH body for `/api/v1/admin/media/{id}`. Every field is optional so callers can ship the
 * single changed value (e.g. the alt-text auto-save on blur). Lengths match the column widths
 * in the migration; longer-form fields (`caption`, `description`) are `TEXT` so we cap them at
 * a generous-but-finite ceiling rather than the DB max to keep payloads small.
 */
export const updateMediaValidator = vine.compile(
    vine.object({
        title: vine.string().trim().maxLength(512).nullable().optional(),
        alt: vine.string().trim().maxLength(512).nullable().optional(),
        caption: vine.string().trim().maxLength(2000).nullable().optional(),
        description: vine.string().trim().maxLength(4000).nullable().optional(),
        filename: vine.string().trim().maxLength(512).optional(),
    }),
);

/** `POST /api/v1/admin/media/folders`: a folder name and, for a subfolder, its parent. */
export const createMediaFolderValidator = vine.compile(
    vine.object({
        name: vine.string().trim().minLength(1).maxLength(80),
        parent_id: vine.number().positive().withoutDecimals().nullable().optional(),
    }),
);

/** `PATCH /api/v1/admin/media/folders/{id}`: rename and / or move under another folder (`null` = top level). */
export const updateMediaFolderValidator = vine.compile(
    vine.object({
        name: vine.string().trim().minLength(1).maxLength(80).optional(),
        parent_id: vine.number().positive().withoutDecimals().nullable().optional(),
    }),
);

/** `POST /api/v1/admin/media/folders/reorder`: every folder of one level, in its new order. */
export const reorderMediaFoldersValidator = vine.compile(
    vine.object({
        parent_id: vine.number().positive().withoutDecimals().nullable().optional(),
        ids: vine.array(vine.number().positive().withoutDecimals()).minLength(1).maxLength(200).distinct(),
    }),
);

/** `POST /api/v1/admin/media/move`: file items into a folder, or out of every folder (`null`). */
export const moveMediaValidator = vine.compile(
    vine.object({
        ids: vine.array(vine.number().positive().withoutDecimals()).minLength(1).maxLength(500).distinct(),
        folder_id: vine.number().positive().withoutDecimals().nullable(),
    }),
);

/**
 * `POST /api/v1/admin/media/import`: the image URL (its fetch and host rules are checked in
 * `#services/media_import`), the folder to file it in, and its alt text.
 */
export const importMediaValidator = vine.compile(
    vine.object({
        url: vine.string().trim().minLength(8).maxLength(2048),
        folder_id: vine.number().positive().withoutDecimals().nullable().optional(),
        alt: vine.string().trim().maxLength(512).nullable().optional(),
    }),
);
