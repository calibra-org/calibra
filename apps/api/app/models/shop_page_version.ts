import { column } from "@adonisjs/lucid/orm";
import type { PageDocument } from "@calibra/composer";

import { ShopPageVersionSchema } from "#database/schema";

/** One published body of a page (append-only; a rollback is a new `restore` version). */
export default class ShopPageVersion extends ShopPageVersionSchema {
    static table = "shop_page_versions";

    @column({ prepare: (value: unknown) => JSON.stringify(value) })
    declare document: PageDocument;
}
