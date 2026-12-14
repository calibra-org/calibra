import { ShopPostSlugSchema } from "#database/schema";

/** One slug a post has (had): the current one and up to `POST_SLUG_HISTORY_MAX` old ones, which redirect. */
export default class ShopPostSlug extends ShopPostSlugSchema {
    static table = "shop_post_slugs";
}
