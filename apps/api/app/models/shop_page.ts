import { column, hasMany } from "@adonisjs/lucid/orm";
import type { HasMany } from "@adonisjs/lucid/types/relations";
import type { PageDocument } from "@calibra/composer";

import { ShopPageSchema } from "#database/schema";
import ShopPageSlug from "#models/shop_page_slug";
import ShopPageTranslation from "#models/shop_page_translation";

/** The display status of a page (first match wins: trashed, scheduled, draft, hidden, published). */
export type PageDisplayStatus = "draft" | "published" | "hidden" | "scheduled" | "trashed";

/**
 * A merchant content page (spec `apps/web/docs/pages.md` §2). Its body is a Composer
 * `PageDocument` (`draft`, versioned in `shop_page_versions`); title and SEO live per locale in
 * `shop_page_translations`; every slug it has had lives in `shop_page_slugs`.
 */
export default class ShopPage extends ShopPageSchema {
    static table = "shop_pages";

    @column({ prepare: (value: unknown) => JSON.stringify(value) })
    declare draft: PageDocument;

    @column({ prepare: (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value)) })
    declare scheduledDocument: PageDocument | null;

    @hasMany(() => ShopPageTranslation, { foreignKey: "pageId" })
    declare translations: HasMany<typeof ShopPageTranslation>;

    @hasMany(() => ShopPageSlug, { foreignKey: "pageId" })
    declare slugs: HasMany<typeof ShopPageSlug>;

    /** Shoppers can open it: visible, published once, not in the trash. */
    get isLive(): boolean {
        return this.visible && this.publishedVersionId !== null && this.deletedAt === null;
    }

    /** §2.6: trashed → scheduled → draft (never published) → hidden → published. */
    get displayStatus(): PageDisplayStatus {
        if (this.deletedAt !== null) return "trashed";
        if (this.scheduledPublishAt !== null) return "scheduled";
        if (this.publishedVersionId === null) return "draft";
        if (!this.visible) return "hidden";
        return "published";
    }
}
