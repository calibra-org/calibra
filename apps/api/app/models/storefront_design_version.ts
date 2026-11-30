import { belongsTo, column } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";
import type { DesignDocument } from "@calibra/composer";

import { StorefrontDesignVersionSchema } from "#database/schema";
import User from "#models/user";

/** One published Composer design (append-only; a rollback is a new `restore` version). */
export default class StorefrontDesignVersion extends StorefrontDesignVersionSchema {
    static table = "storefront_design_versions";

    @column({ prepare: (value: unknown) => JSON.stringify(value) })
    declare document: DesignDocument;

    @belongsTo(() => User, { foreignKey: "publishedBy" })
    declare publisher: BelongsTo<typeof User>;
}
