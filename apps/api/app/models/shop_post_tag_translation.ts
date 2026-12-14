import { ShopPostTagTranslationSchema } from "#database/schema";

/** A blog tag's name in one locale. */
export default class ShopPostTagTranslation extends ShopPostTagTranslationSchema {
    static table = "shop_post_tag_translations";
}
