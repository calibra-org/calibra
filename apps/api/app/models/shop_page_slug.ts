import { ShopPageSlugSchema } from "#database/schema";

/** One slug a page has (had): the current one and up to 10 old ones, which redirect to the page. */
export default class ShopPageSlug extends ShopPageSlugSchema {
    static table = "shop_page_slugs";
}
