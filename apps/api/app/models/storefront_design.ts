import { belongsTo, column } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";
import type { DesignDocument } from "@calibra/composer";

import { StorefrontDesignSchema } from "#database/schema";
import StorefrontDesignVersion from "#models/storefront_design_version";

/** The private draft design of one tenant × template (Composer). One row, created lazily. */
export default class StorefrontDesign extends StorefrontDesignSchema {
    static table = "storefront_designs";

    @column({ prepare: (value: unknown) => JSON.stringify(value) })
    declare draft: DesignDocument;

    @belongsTo(() => StorefrontDesignVersion, { foreignKey: "publishedVersionId" })
    declare publishedVersion: BelongsTo<typeof StorefrontDesignVersion>;
}
