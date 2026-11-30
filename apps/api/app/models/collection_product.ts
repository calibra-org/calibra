import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { CollectionProductSchema } from "#database/schema";
import Product from "#models/product";

/** One hand-picked item of a manual collection, in its drag-and-drop `position`. */
export default class CollectionProduct extends CollectionProductSchema {
    static table = "collection_products";

    @belongsTo(() => Product, { foreignKey: "productId" })
    declare product: BelongsTo<typeof Product>;
}
