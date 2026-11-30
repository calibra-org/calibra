import { BannerTranslationSchema } from "#database/schema";

/** Per-locale alt text and optional overlay copy of a banner. */
export default class BannerTranslation extends BannerTranslationSchema {
    static table = "banner_translations";
}
