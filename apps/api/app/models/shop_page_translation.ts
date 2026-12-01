import { ShopPageTranslationSchema } from "#database/schema";

/** A page's title and SEO in one locale (`fa` always exists; `en` when the owner wrote one). */
export default class ShopPageTranslation extends ShopPageTranslationSchema {
    static table = "shop_page_translations";
}
