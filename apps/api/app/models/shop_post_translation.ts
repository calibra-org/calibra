import { ShopPostTranslationSchema } from "#database/schema";

/**
 * A post's draft title, excerpt, SEO and cover alt in one locale (`fa` always exists). The title is
 * draft content: only the draft autosave writes it, and the live title is on the published version.
 */
export default class ShopPostTranslation extends ShopPostTranslationSchema {
    static table = "shop_post_translations";
}
