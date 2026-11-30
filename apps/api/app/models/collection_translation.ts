import { CollectionTranslationSchema } from "#database/schema";

/** A collection's title + description in one locale (fa / en). */
export default class CollectionTranslation extends CollectionTranslationSchema {
    static table = "collection_translations";
}
