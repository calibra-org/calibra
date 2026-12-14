import { belongsTo, hasMany, manyToMany } from "@adonisjs/lucid/orm";
import type { BelongsTo, HasMany, ManyToMany } from "@adonisjs/lucid/types/relations";

import { ShopPostCategorySchema } from "#database/schema";
import ShopPost from "#models/shop_post";
import ShopPostCategorySlug from "#models/shop_post_category_slug";
import ShopPostCategoryTranslation from "#models/shop_post_category_translation";

/**
 * A blog category: a tree (`parentId`, sibling `position` written only by drag-and-drop reorder),
 * names and SEO per locale, and a slug history whose old slugs redirect.
 */
export default class ShopPostCategory extends ShopPostCategorySchema {
    static table = "shop_post_categories";

    @hasMany(() => ShopPostCategoryTranslation, { foreignKey: "categoryId" })
    declare translations: HasMany<typeof ShopPostCategoryTranslation>;

    @hasMany(() => ShopPostCategorySlug, { foreignKey: "categoryId" })
    declare slugs: HasMany<typeof ShopPostCategorySlug>;

    @belongsTo(() => ShopPostCategory, { foreignKey: "parentId" })
    declare parent: BelongsTo<typeof ShopPostCategory>;

    @hasMany(() => ShopPostCategory, { foreignKey: "parentId" })
    declare children: HasMany<typeof ShopPostCategory>;

    @manyToMany(() => ShopPost, {
        pivotTable: "shop_post_category_links",
        localKey: "id",
        pivotForeignKey: "category_id",
        relatedKey: "id",
        pivotRelatedForeignKey: "post_id",
    })
    declare posts: ManyToMany<typeof ShopPost>;
}
