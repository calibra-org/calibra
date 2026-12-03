import { BaseTransformer } from "@adonisjs/core/transformers";

import type MediaFolder from "#models/media_folder";

/**
 * A media library folder. `media_count` is how many files sit directly in it (its subfolders count
 * their own), set by the controller into `$extras.media_count`.
 */
export default class MediaFolderTransformer extends BaseTransformer<MediaFolder> {
    toObject() {
        const folder = this.resource;
        return {
            id: Number(folder.id),
            parent_id: folder.parentId === null ? null : Number(folder.parentId),
            name: folder.name,
            position: folder.position,
            media_count: Number(folder.$extras.media_count ?? 0),
        };
    }
}
