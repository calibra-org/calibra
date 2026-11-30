import { belongsTo, hasMany } from "@adonisjs/lucid/orm";
import type { BelongsTo, HasMany } from "@adonisjs/lucid/types/relations";

import { CollectionSchema } from "#database/schema";
import CollectionProduct from "#models/collection_product";
import CollectionTranslation from "#models/collection_translation";
import Media from "#models/media";

/** A saved, linkable product set: hand-picked items (`manual`) or a filter rule (`rule`). */
export default class Collection extends CollectionSchema {
    static table = "collections";

    @hasMany(() => CollectionTranslation, { foreignKey: "collectionId" })
    declare translations: HasMany<typeof CollectionTranslation>;

    @hasMany(() => CollectionProduct, { foreignKey: "collectionId" })
    declare items: HasMany<typeof CollectionProduct>;

    @belongsTo(() => Media, { foreignKey: "imageMediaId" })
    declare image: BelongsTo<typeof Media>;
}
