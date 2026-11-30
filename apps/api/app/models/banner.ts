import { belongsTo, column, hasMany } from "@adonisjs/lucid/orm";
import type { BelongsTo, HasMany } from "@adonisjs/lucid/types/relations";
import type { LinkValue } from "@calibra/links";

import { BannerSchema } from "#database/schema";
import BannerTranslation from "#models/banner_translation";
import Media from "#models/media";

/** One merchandising banner inside a placement (`home_hero`, `home_promo`, …). */
export default class Banner extends BannerSchema {
    static table = "banners";

    /** The structured link (`@calibra/links`); `link_url` is the raw legacy fallback. */
    @column({ prepare: (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value)) })
    declare link: LinkValue | null;

    @hasMany(() => BannerTranslation, { foreignKey: "bannerId" })
    declare translations: HasMany<typeof BannerTranslation>;

    @belongsTo(() => Media, { foreignKey: "desktopMediaId" })
    declare desktopMedia: BelongsTo<typeof Media>;

    @belongsTo(() => Media, { foreignKey: "mobileMediaId" })
    declare mobileMedia: BelongsTo<typeof Media>;
}
