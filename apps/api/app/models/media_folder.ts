import { MediaFolderSchema } from "#database/schema";

/** A media library folder (`media_folders`): the owner's own grouping of files, two levels deep at most. */
export default class MediaFolder extends MediaFolderSchema {
    static table = "media_folders";
}
