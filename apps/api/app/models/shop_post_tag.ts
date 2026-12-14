import { hasMany, manyToMany } from "@adonisjs/lucid/orm";
import type { HasMany, ManyToMany } from "@adonisjs/lucid/types/relations";

import { ShopPostTagSchema } from "#database/schema";
import ShopPost from "#models/shop_post";
import ShopPostTagTranslation from "#models/shop_post_tag_translation";

/** A blog tag: flat, a name per locale, no slug history (old tag URLs 404). */
export default class ShopPostTag extends ShopPostTagSchema {
    static table = "shop_post_tags";

    @hasMany(() => ShopPostTagTranslation, { foreignKey: "tagId" })
    declare translations: HasMany<typeof ShopPostTagTranslation>;

    @manyToMany(() => ShopPost, {
        pivotTable: "shop_post_tag_links",
        localKey: "id",
        pivotForeignKey: "tag_id",
        relatedKey: "id",
        pivotRelatedForeignKey: "post_id",
    })
    declare posts: ManyToMany<typeof ShopPost>;
}
