import { ShopPostCategoryTranslationSchema } from "#database/schema";

/** A blog category's name, description and SEO in one locale. */
export default class ShopPostCategoryTranslation extends ShopPostCategoryTranslationSchema {
    static table = "shop_post_category_translations";
}
