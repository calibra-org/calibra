import { column } from "@adonisjs/lucid/orm";
import type { PostDocument } from "@raayti/composer/post";

import { ShopPostVersionSchema } from "#database/schema";

/**
 * One published body of a post with its titles, public author name and computed stats (append-only;
 * a rollback is a new `restore` version). Public reads take the title from here.
 */
export default class ShopPostVersion extends ShopPostVersionSchema {
    static table = "shop_post_versions";

    @column({ prepare: (value: unknown) => JSON.stringify(value) })
    declare document: PostDocument;

    /** The products the body's product blocks reference (`bigint[]`, read back as numbers). */
    @column({ consume: (value: unknown) => (Array.isArray(value) ? value.map(Number) : []) })
    declare productIds: number[];
}
