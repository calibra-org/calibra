import { ShopPostCategorySlugSchema } from "#database/schema";

/** One slug a blog category has (had); old ones redirect to the category. */
export default class ShopPostCategorySlug extends ShopPostCategorySlugSchema {
    static table = "shop_post_category_slugs";
}
